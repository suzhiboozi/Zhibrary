import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App.jsx'
import { request } from './api.js'

// Run against a separately started in-memory backend, never the saved library.
const base = process.env.LIBRIS_INTEGRATION_URL
const realFetch = globalThis.fetch
const integration = base ? describe : describe.skip
integration('Frontend connected to the real library API', () => {
 let cookie = ''
 beforeEach(() => {
  if (base !== 'http://127.0.0.1:8082') throw new Error('Use the isolated integration backend on port 8082.')
  cookie = ''
  vi.stubGlobal('fetch', async (path, options={}) => {
   const { signal, ...rest } = options
   const response = await realFetch(`${base}${path}`, {...rest, headers:{...rest.headers,...(cookie?{Cookie:cookie}:{})}})
   const setCookie = response.headers.get('set-cookie')
   if(setCookie) cookie = setCookie.split(';')[0]
   return response
  })
 })
 const post = (path, data) => request(path,{method:'POST',body:JSON.stringify(data)})
 const staffLogin = () => post('/auth/login',{username:'admin@libris.local',password:'admin123'})
 const nav = name => within(screen.getByRole('navigation',{name:'Main navigation'})).getByRole('button',{name,exact:true})
 const signOut = async user => {await user.click(screen.getByLabelText('View profile'));await user.click(screen.getByRole('button',{name:'Sign out'}));await screen.findByRole('button',{name:'User portal'})}
 const staffThroughUI = async user => {await user.click(screen.getByRole('button',{name:'Admin / Librarian portal'}));await user.click(screen.getByRole('button',{name:'admin@libris.local / admin123'}));await user.click(screen.getByRole('button',{name:'Sign in',exact:true}));await screen.findByRole('heading',{name:'Library overview'})}
 it('registers, requests a loan, approves it, returns it and restores a session', async()=>{
  const user=userEvent.setup();const username=`reader${Date.now()}`
  render(<App/>);await user.click(screen.getByRole('button',{name:'User portal'}));await user.click(screen.getByRole('button',{name:'Register',exact:true}))
  for(const [label,value] of [['First name *','Workflow'],['Last name *','Reader'],['Email address *',`${username}@test.local`],['Username *',username],['Password *','password123']])await user.type(screen.getByLabelText(label),value)
  await user.click(screen.getByRole('button',{name:'Create account'}));await screen.findByText(/Account created successfully/)
  await user.click(screen.getAllByRole('button',{name:'Sign in',exact:true}).at(-1));await screen.findByRole('heading',{name:'Member overview'})
  await user.click(nav('Catalogue'))
  const card=screen.getByRole('heading',{name:'El Filibusterismo'}).closest('article')
  await user.click(within(card).getByRole('button',{name:/Request to borrow/}));await user.click(screen.getByRole('button',{name:'Submit borrowing request'}));await screen.findByText(/Request sent for/)
  await signOut(user);await staffThroughUI(user);await user.click(nav('Borrow requests'))
  await user.click(await screen.findByRole('button',{name:`Approve El Filibusterismo for ${username}`}));await screen.findByText(/Request approved/)
  await user.click(nav('Circulation'));await user.click(await screen.findByRole('button',{name:'Renew loan'}));await screen.findByText('Changes saved.');const checkin=await screen.findByRole('button',{name:'Check in'});await user.click(checkin);await screen.findByText('Changes saved.')
  const history=await request(`/borrow/${username}`);expect(history).toHaveLength(1);expect(history[0].status).toBe('RETURNED')
  await signOut(user)
  await user.click(screen.getByRole('button',{name:'User portal'}));await user.type(screen.getByLabelText('Username *'),username);await user.type(screen.getByLabelText('Password *'),'password123');await user.click(screen.getAllByRole('button',{name:'Sign in',exact:true}).at(-1));await screen.findByRole('heading',{name:'Member overview'})
  await user.click(nav('Borrowed books'));expect(await screen.findByText('Return history (1)')).toBeTruthy()
  expect((await request('/auth/me')).username).toBe(username)
 },20000)
 it('adds, edits, changes copy status, filters, visits every staff section and deletes an unused title',async()=>{
  await staffLogin();const user=userEvent.setup();const title=`Integration title ${Date.now()}`
  render(<App/>);await screen.findByRole('heading',{name:'Library overview'});await user.click(nav('Add a book'))
  for(const [label,value] of [['Book Title *',title],['ISBN *',String(Date.now())],['Author *','Integration Writer'],['Category / Genre *','Fiction'],['Publication Year *','2024'],['Number of copies','2']])await user.type(screen.getByLabelText(label),value)
  await user.click(screen.getByRole('button',{name:'Add to catalogue'}));await screen.findByText(/successfully added/)
  let row=screen.getAllByText(title,{selector:'strong'}).find(e=>e.closest('tr')).closest('tr');await user.click(within(row).getByRole('button',{name:'Edit details & copies'}))
  await user.type(screen.getByLabelText('Description'),'Verified description');await user.click(screen.getByRole('button',{name:'Save book details'}));await waitFor(()=>expect(screen.queryByRole('button',{name:'Save book details'})).toBeNull())
  row=screen.getAllByText(title,{selector:'strong'}).find(e=>e.closest('tr')).closest('tr');expect(within(row).getByRole('combobox').disabled).toBe(true)
  await user.click(within(row).getByRole('button',{name:'Edit details & copies'}));await user.selectOptions(screen.getByLabelText('Copy 2'),'LOST');await waitFor(()=>expect(screen.queryByLabelText('Copy 2')).toBeNull())
  await user.selectOptions(screen.getByLabelText('Filter by status'),'LOST');expect(screen.getAllByText(title,{selector:'strong'}).find(e=>e.closest('tr'))).toBeTruthy()
  for(const label of ['Registered members','Borrow requests','Fines','Circulation','Reservations','Borrowing rules','Activity log','Overview']){
   const actual=label==='Registered members'?'Members':label;await user.click(nav(actual));await waitFor(()=>expect(screen.queryByText(/Request failed with status|Cannot reach the library/)).toBeNull())
  }
  await user.click(nav('Catalogue'));vi.spyOn(window,'confirm').mockReturnValue(true);row=screen.getAllByText(title,{selector:'strong'}).find(e=>e.closest('tr')).closest('tr');await user.click(within(row).getByRole('button',{name:/Delete/}));await screen.findByText(/has been deleted/)
 },20000)
 it('saves policy settings, records condition fees, payments and waivers, and suspends and restores a member',async()=>{
  await staffLogin();const username=`finance${Date.now()}`
  await post('/auth/register',{firstName:'Fine',lastName:'Reader',email:`${username}@test.local`,username,password:'password123'})
  const members=await request('/admin/members');const member=members.find(m=>m.username===username)
  const books=await request('/books');const loan=await post('/admin/checkout',{isbn:books.find(b=>b.status==='AVAILABLE').isbn,borrowerId:String(member.id)})
  const user=userEvent.setup();render(<App/>);await screen.findByRole('heading',{name:'Library overview'});await user.click(nav('Circulation'))
  await user.selectOptions(await screen.findByLabelText(`Return condition for loan ${loan.id}`),'DAMAGED');await user.clear(screen.getByLabelText(`Condition fee for loan ${loan.id}`));await user.type(screen.getByLabelText(`Condition fee for loan ${loan.id}`),'50')
  await user.click(screen.getByRole('button',{name:'Check in'}));await screen.findByText('Changes saved.')
  await user.click(nav('Fines'));await user.selectOptions(await screen.findByLabelText('Borrower with unpaid fines'),String(member.id));await user.type(screen.getByLabelText('Amount in pesos'),'20');await user.type(screen.getByLabelText('Payment reference / waiver reason'),'Integration receipt');await user.click(screen.getByRole('button',{name:'Save fine transaction'}));await screen.findByText('Changes saved.')
  expect((await request('/admin/members')).find(m=>m.id===member.id).outstandingFine).toBe(30)
  await user.selectOptions(screen.getByLabelText('Borrower with unpaid fines'),String(member.id));await user.selectOptions(screen.getByLabelText('Transaction type'),'waiver');await user.type(screen.getByLabelText('Amount in pesos'),'30');await user.type(screen.getByLabelText('Payment reference / waiver reason'),'Integration waiver');await user.click(screen.getByRole('button',{name:'Save fine transaction'}));await screen.findByText('Changes saved.')
  expect((await request('/admin/members')).find(m=>m.id===member.id).outstandingFine).toBe(0)
  await user.click(nav('Members'));let row=(await screen.findByText(new RegExp(`${member.firstName} ${member.lastName}`),{selector:'td'})).closest('tr');await user.click(within(row).getByRole('button',{name:'Suspend borrowing'}));await screen.findByText('Changes saved.');expect((await request('/admin/members')).find(m=>m.id===member.id).suspended).toBe(true)
  await user.click(screen.getByRole('button',{name:'Restore borrowing'}));await screen.findByText('Changes saved.');expect((await request('/admin/members')).find(m=>m.id===member.id).suspended).toBe(false)
  await user.click(nav('Borrowing rules'));const days=await screen.findByLabelText('Loan duration in days');await user.clear(days);await user.type(days,'14');const rate=screen.getByLabelText('Daily fine rate in pesos');await user.clear(rate);await user.type(rate,'5');await user.click(screen.getByRole('button',{name:'Save borrowing policies'}));await screen.findByText('Changes saved.');expect((await request('/policies')).loanDays).toBe(14);expect((await request('/admin/fines/policy')).dailyRate).toBe(5)
 },20000)

 it('joins a waitlist, shows a ready notice after check-in and cancels the reservation through the staff screen',async()=>{
  await staffLogin();const tag=String(Date.now());const username=`queue${tag}`,holder=`holder${tag}`;
  for(const name of [username,holder])await post('/auth/register',{firstName:name,lastName:'Queue',email:`${name}@test.local`,username:name,password:'password123'})
  const members=await request('/admin/members');const borrower=members.find(m=>m.username===holder)
  const book=await post('/books',{title:`Queue title ${tag}`,isbn:tag,author:'Queue Writer',category:'Fiction',publicationYear:2024,numberOfCopies:1})
  await post('/admin/checkout',{isbn:book.isbn,borrowerId:String(borrower.id)})
  await post('/auth/login',{username,password:'password123'});const user=userEvent.setup();render(<App/>);await screen.findByRole('heading',{name:'Member overview'});await user.click(nav('Catalogue'));await user.type(screen.getByLabelText('Search books'),book.title)
  await user.click(screen.getByRole('button',{name:/Join waitlist/}));await screen.findByText(/You joined the waitlist/)
  await signOut(user);await staffThroughUI(user);await user.click(nav('Circulation'));await user.click(await screen.findByRole('button',{name:'Check in'}));await screen.findByText('Changes saved.')
  await signOut(user);await user.click(screen.getByRole('button',{name:'User portal'}));await user.type(screen.getByLabelText('Username *'),username);await user.type(screen.getByLabelText('Password *'),'password123');await user.click(screen.getAllByRole('button',{name:'Sign in',exact:true}).at(-1));await screen.findByText(/Ready to collect!/)
  await signOut(user);await staffThroughUI(user);await user.click(nav('Reservations'));const row=(await screen.findByText(username,{selector:'td'})).closest('tr');await user.click(within(row).getByRole('button',{name:'Cancel reservation'}));await screen.findByText('Changes saved.');expect((await request('/admin/reservations')).find(e=>e.user.username===username).cancelled).toBe(true)
 },20000)
})
