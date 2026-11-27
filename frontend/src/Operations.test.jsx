import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { Operations, BookEditor, MemberExtras } from "./Operations.jsx";

function api(handler) {
  const fetch = vi.fn(async (url, options = {}) => ({
    ok: true,
    status: 200,
    json: async () => handler(url, options),
  }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const member = {
  id: 7,
  username: "reader",
  firstName: "Test",
  lastName: "Reader",
  email: "reader@test.local",
  role: "USER",
  outstandingFine: 30,
};
const book = {
  id: 2,
  title: "Test Book",
  isbn: "12345",
  author: "Writer",
  category: "Fiction",
  publicationYear: 2024,
  status: "AVAILABLE",
  copies: ["AVAILABLE", "LOST"],
  numberOfCopies: 2,
};

describe("New library operations", () => {
  it("checks out using the ISBN and borrower ID", async () => {
    const fetch = api((url) => (url.endsWith("/members") ? [member] : []));
    const change = vi.fn();
    render(<Operations tab="circulation" backendOnline onChange={change} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Book ISBN"), "12345");
    await user.selectOptions(
      screen.getByLabelText("Borrower ID"),
      await screen.findByRole("option", { name: /#7/ }),
    );
    await user.click(screen.getByRole("button", { name: "Lend book" }));
    await screen.findByText("Changes saved.");
    expect(
      fetch.mock.calls.some(
        ([url, o]) =>
          url === "/api/admin/checkout" &&
          JSON.parse(o.body).borrowerId === "7" &&
          JSON.parse(o.body).isbn === "12345",
      ),
    ).toBe(true);
    expect(change).toHaveBeenCalledOnce();
  });
  it("submits a payment with a reference", async () => {
    const fetch = api((url) => (url.endsWith("/members") ? [member] : []));
    render(<Operations tab="fines" backendOnline onChange={vi.fn()} />);
    const user = userEvent.setup();
    await user.selectOptions(
      screen.getByLabelText("Borrower with unpaid fines"),
      await screen.findByRole("option", { name: /#7/ }),
    );
    await user.type(screen.getByLabelText("Amount in pesos"), "20");
    await user.type(
      screen.getByLabelText("Payment reference / waiver reason"),
      "Receipt 123",
    );
    await user.click(
      screen.getByRole("button", { name: "Save fine transaction" }),
    );
    await screen.findByText("Changes saved.");
    expect(
      fetch.mock.calls.some(
        ([url, o]) =>
          url === "/api/admin/members/7/settle" &&
          JSON.parse(o.body).reason === "Receipt 123" &&
          JSON.parse(o.body).amount === "20",
      ),
    ).toBe(true);
  });
  it("edits book details and retains copy count", async () => {
    const fetch = api(() => book),
      save = vi.fn();
    render(<BookEditor book={book} onClose={vi.fn()} onSave={save} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Description"), "A new description");
    await user.click(screen.getByRole("button", { name: "Save book details" }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
      description: "A new description",
      numberOfCopies: 2,
    });
  });
  it("shows a ready-to-collect reservation notice", async () => {
    api(() => [
      {
        id: 1,
        book,
        assignedUntil: "2026-12-01",
        requestedDate: "2026-11-20",
        claimed: false,
      },
    ]);
    render(<MemberExtras session={member} books={[book]} />);
    expect(await screen.findByText(/Ready to collect!/)).toBeTruthy();
  });
  it("shows announced upcoming books", () => {
    api(() => []);
    render(
      <MemberExtras
        session={member}
        books={[{ ...book, expectedDate: "2099-12-01" }]}
        upcoming
      />,
    );
    expect(screen.getByText("Test Book")).toBeTruthy();
    expect(screen.getByText("2099-12-01")).toBeTruthy();
  });
});

describe('Audit regressions', () => {
  it('reuses a payment request ID after a network failure and clears the successful form', async () => {
    const attempts=[]
    vi.stubGlobal('fetch',vi.fn(async(url,options={})=>{
      if(url.endsWith('/settle')){attempts.push(JSON.parse(options.body));if(attempts.length===1)throw new TypeError('Offline')}
      return {ok:true,status:200,json:async()=>url.endsWith('/members')?[member]:[]}
    }))
    render(<Operations tab="fines" backendOnline onChange={vi.fn()}/>);const user=userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Borrower with unpaid fines'),await screen.findByRole('option',{name:/#7/}))
    await user.type(screen.getByLabelText('Amount in pesos'),'10');await user.type(screen.getByLabelText('Payment reference / waiver reason'),'Receipt retry')
    await user.click(screen.getByRole('button',{name:'Save fine transaction'}));await screen.findByText(/Cannot reach the library/)
    await user.click(screen.getByRole('button',{name:'Save fine transaction'}));await screen.findByText('Changes saved.')
    expect(attempts).toHaveLength(2);expect(attempts[0].requestId).toBe(attempts[1].requestId)
    expect(screen.getByLabelText('Amount in pesos').value).toBe('');expect(screen.getByLabelText('Payment reference / waiver reason').value).toBe('')
  })
  it('saves borrowing rules and the fine rate in one request', async()=>{
    const fetch=api(url=>url==='/api/policies'?{maxBooks:3,loanDays:7}:url.endsWith('/fines/policy')?{dailyRate:10}:[])
    render(<Operations tab="policies" backendOnline onChange={vi.fn()}/>);const user=userEvent.setup()
    await waitFor(()=>expect(screen.getByLabelText('Daily fine rate in pesos').value).toBe('10'))
    await user.clear(screen.getByLabelText('Daily fine rate in pesos'));await user.type(screen.getByLabelText('Daily fine rate in pesos'),'5')
    await user.click(screen.getByRole('button',{name:'Save borrowing policies'}));await screen.findByText('Changes saved.')
    const writes=fetch.mock.calls.filter(([,o])=>o.method==='PUT');expect(writes).toHaveLength(1);expect(writes[0][0]).toBe('/api/admin/policies');expect(JSON.parse(writes[0][1].body)).toEqual({maxBooks:3,loanDays:7,dailyRate:5})
  })
  it('allows retrying when the initial directory load fails',async()=>{
    let calls=0
    vi.stubGlobal('fetch',vi.fn(async url=>{
      if(url.endsWith('/members')&&++calls===1)throw new TypeError('Offline')
      return {ok:true,status:200,json:async()=>[]}
    }))
    render(<Operations tab="members" backendOnline onChange={vi.fn()}/>);await screen.findByText(/Cannot reach the library/)
    await userEvent.setup().click(screen.getByRole('button',{name:'Retry loading'}));await waitFor(()=>expect(screen.queryByRole('button',{name:'Retry loading'})).toBeNull())
  })
})
