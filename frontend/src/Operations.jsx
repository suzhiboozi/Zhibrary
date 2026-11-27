import React, { useEffect, useState, useRef } from "react";
import { request } from "./api.js";
import { today } from "./dates.js";

const money = (n) => `₱${Number(n || 0).toFixed(2)}`;
function Input({ label, ...props }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input {...props} />
    </label>
  );
}
function Rows({ columns, rows, empty = "No records yet." }) {
  return rows.length ? (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  ) : (
    <p className="muted">{empty}</p>
  );
}

export function Operations({ tab, backendOnline, onChange }) {
  const [members, setMembers] = useState([]),
    [loans, setLoans] = useState([]),
    [queue, setQueue] = useState([]),
    [activity, setActivity] = useState([]);
  const [policy, setPolicy] = useState({ maxBooks: 3, loanDays: 7 }),
    [rate, setRate] = useState("10");
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [person, setPerson] = useState(""),
    [conditions, setConditions] = useState({}),
    [fees, setFees] = useState({});
  const actionLock = useRef(false);
  const [formRevision, setFormRevision] = useState(0);
  const actionAttempts = useRef(new Map());
  const [loaded, setLoaded] = useState(false);
  const load = async () => {
    if (tab === "circulation" || tab === "members" || tab === "fines") {
      const [m, l] = await Promise.all([
        request("/admin/members"),
        request("/admin/loans"),
      ]);
      setMembers(m);
      setLoans(l);
    }
    if (tab === "reservations") setQueue(await request("/admin/reservations"));
    if (tab === "activity") setActivity(await request("/admin/activity"));
    if (tab === "policies") {
      const [p, f] = await Promise.all([
        request("/policies"),
        request("/admin/fines/policy"),
      ]);
      setPolicy(p);
      setRate(String(f.dailyRate));
    }
  };
  useEffect(() => {
    setLoaded(false);
    let mounted = true;
    load().then(() => {if(mounted)setLoaded(true)}).catch((e) => {if(mounted)setNotice(e.message)});
    return () => {mounted=false};
  }, [tab, backendOnline]);
  const run = async (action) => {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setNotice("");
    try {
      await action();
      await load();
      await onChange();
      setNotice("Changes saved.");
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
      actionLock.current = false;
    }
  };
  const post = async (path, data) => {
    const retryable = path.endsWith('/settle') || path.endsWith('/renew');
    if(retryable){
      const fingerprint=JSON.stringify(data || {});
      if(actionAttempts.current.get(path)?.fingerprint!==fingerprint)actionAttempts.current.set(path,{fingerprint,id:crypto.randomUUID()});
      data={...data,requestId:actionAttempts.current.get(path).id};
    }
    const result = await request(path, {
      method: "POST",
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    if(retryable)actionAttempts.current.delete(path);
    return result;
  };
  const submit = (action) => (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    run(async () => {
      await action(data);
      form.reset();
      setFormRevision(value=>value+1);
    });
  };
  const active = loans.filter((l) => l.status === "ACTIVE");
  return (
    <div className="operations">
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {!loaded && <button type="button" className="secondary" disabled={busy || !backendOnline} onClick={async()=>{setBusy(true);try{await load();setLoaded(true);setNotice('')}catch(e){setNotice(e.message)}finally{setBusy(false)}}}>Retry loading</button>}
      <fieldset disabled={busy || !backendOnline || !loaded} className="operations-fields">
        {tab === "circulation" && (
          <>
            <form
              className="form-panel"
              key={`checkout-${formRevision}`}
              onSubmit={submit((d) => post("/admin/checkout", d))}
            >
              <h2>Check out a book</h2>
              <p className="muted">
                Enter the ISBN and borrower ID. The current loan policy sets the
                due date.
              </p>
              <div className="form-grid">
                <Input label="Book ISBN" name="isbn" required />
                <label className="field">
                  <span>Borrower ID</span>
                  <select name="borrowerId" required>
                    <option value="">Select a borrower</option>
                    {members
                      .filter((u) => u.role === "USER")
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          #{u.id} · {u.firstName} {u.lastName} · @{u.username}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              <button className="primary">Lend book</button>
            </form>
            <section className="table-panel">
              <h2>Check in and renew ({active.length} active)</h2>
              <p className="muted">
                Inspect the returned copy. Overdue fees use the saved daily
                rate; add a condition fee for damage or loss.
              </p>
              <Rows
                columns={[
                  "Loan / borrower",
                  "Book / copy",
                  "Due date",
                  "Condition",
                  "Damage / loss fee",
                  "Actions",
                ]}
                rows={active.map((l) => (
                  <tr key={l.id}>
                    <td>
                      #{l.id} · {l.user?.username}
                      <br />
                      <small>Borrower #{l.user?.id}</small>
                    </td>
                    <td>
                      {l.book?.title}
                      <br />
                      <small>Copy {(l.copyIndex ?? 0) + 1}</small>
                    </td>
                    <td>{l.dueDate}</td>
                    <td>
                      <select
                        aria-label={`Return condition for loan ${l.id}`}
                        value={conditions[l.id] || "GOOD"}
                        onChange={(e) => {
                          setConditions({
                            ...conditions,
                            [l.id]: e.target.value,
                          });
                          setFees({ ...fees, [l.id]: "0" });
                        }}
                      >
                        <option value="GOOD">Good → available</option>
                        <option value="DAMAGED">Damaged → maintenance</option>
                        <option value="LOST">Unreturned → lost</option>
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label={`Condition fee for loan ${l.id}`}
                        type="number"
                        min="0"
                        max="1000000"
                        step="0.01"
                        disabled={
                          !conditions[l.id] || conditions[l.id] === "GOOD"
                        }
                        value={fees[l.id] || "0"}
                        onChange={(e) =>
                          setFees({ ...fees, [l.id]: e.target.value })
                        }
                      />
                    </td>
                    <td>
                      <div className="approval-actions">
                        <button
                          className="primary"
                          onClick={() =>
                            run(() =>
                              post(`/borrow/${l.id}/return`, {
                                condition: conditions[l.id] || "GOOD",
                                conditionFee: fees[l.id] || "0",
                              }),
                            )
                          }
                        >
                          Check in
                        </button>
                        <button
                          className="secondary"
                          onClick={() =>
                            run(() => post(`/admin/loans/${l.id}/renew`))
                          }
                        >
                          Renew loan
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              />
            </section>
          </>
        )}
        {tab === "members" && (
          <section className="table-panel">
            <h2>Borrower accounts and history</h2>
            <Rows
              columns={["Borrower ID", "Member", "Account status", "Actions"]}
              rows={members
                .filter((u) => u.role === "USER")
                .map((u) => (
                  <tr key={u.id}>
                    <td>#{u.id}</td>
                    <td>
                      {u.firstName} {u.lastName}
                      <br />
                      {u.email}
                    </td>
                    <td>
                      {u.suspended
                        ? "Suspended"
                        : u.outstandingFine > 0 ||
                            active.some(
                              (l) =>
                                l.user?.id === u.id &&
                                l.dueDate <
                                  today(),
                            )
                          ? "Borrowing restricted"
                          : "Active"}
                    </td>
                    <td>
                      <button
                        className="secondary"
                        onClick={() => setPerson(String(u.id))}
                      >
                        View history
                      </button>
                      <button
                        className="secondary"
                        onClick={() =>
                          run(() =>
                            request(`/admin/members/${u.id}/status`, {
                              method: "PATCH",
                              body: JSON.stringify({ suspended: !u.suspended }),
                            }),
                          )
                        }
                      >
                        {u.suspended
                          ? "Restore borrowing"
                          : "Suspend borrowing"}
                      </button>
                    </td>
                  </tr>
                ))}
            />
            {person && (
              <>
                <h3>Borrowing history · borrower #{person}</h3>
                <Rows
                  columns={["Book", "Borrowed", "Due", "Returned", "Fine"]}
                  rows={loans
                    .filter((l) => String(l.user?.id) === person)
                    .map((l) => (
                      <tr key={l.id}>
                        <td>{l.book?.title}</td>
                        <td>{l.borrowedDate}</td>
                        <td>{l.dueDate}</td>
                        <td>{l.returnedDate || "Currently borrowed"}</td>
                        <td>{money(l.fine)}</td>
                      </tr>
                    ))}
                />
              </>
            )}
          </section>
        )}
        {tab === "fines" && (
          <section className="form-panel">
            <h2>Record a payment or waive a balance</h2>
            <Rows
              columns={["Borrower", "Outstanding balance"]}
              rows={members
                .filter((u) => u.outstandingFine > 0)
                .map((u) => (
                  <tr key={u.id}>
                    <td>
                      #{u.id} · {u.firstName} {u.lastName}
                    </td>
                    <td>{money(u.outstandingFine)}</td>
                  </tr>
                ))}
            />
            <form
              key={`settlement-${formRevision}`}
              onSubmit={submit((d) =>
                post(`/admin/members/${d.borrowerId}/settle`, d),
              )}
            >
              <div className="form-grid">
                <label className="field">
                  <span>Borrower with unpaid fines</span>
                  <select name="borrowerId" required>
                    <option value="">Select member</option>
                    {members
                      .filter((u) => u.outstandingFine > 0)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          #{u.id} · {u.username} · {money(u.outstandingFine)}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="field">
                  <span>Transaction type</span>
                  <select name="type">
                    <option value="payment">Record payment</option>
                    <option value="waiver">Waive fine</option>
                  </select>
                </label>
                <Input
                  label="Amount in pesos"
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                />
                <Input
                  label="Payment reference / waiver reason"
                  name="reason"
                  maxLength="255"
                  required
                />
              </div>
              <button className="primary">Save fine transaction</button>
            </form>
            <p className="muted">
              Payments and waivers appear in Activity with their amount,
              librarian, reference, and time.
            </p>
          </section>
        )}
        {tab === "reservations" && (
          <section className="table-panel">
            <h2>Reservation waitlist queue</h2>
            <p className="muted">
              A returned copy is held for the next reader for three days.
              Readers see ready-to-collect notices on their dashboard.
            </p>
            <button className="secondary" onClick={() => run(async () => {})}>
              Refresh reservations
            </button>
            <Rows
              columns={[
                "Queue ID",
                "Book",
                "Borrower",
                "Requested",
                "Status",
                "Action",
              ]}
              rows={queue.map((e) => (
                <tr key={e.id}>
                  <td>#{e.id}</td>
                  <td>{e.book?.title}</td>
                  <td>{e.user?.username}</td>
                  <td>{e.requestedDate}</td>
                  <td>
                    {e.cancelled
                      ? "Cancelled / expired"
                      : e.claimed
                        ? "Claimed"
                        : e.assignedUntil
                          ? `Ready · claim by ${e.assignedUntil}`
                          : "Waiting"}
                  </td>
                  <td>
                    {!e.claimed && !e.cancelled && (
                      <button
                        className="secondary"
                        onClick={() =>
                          run(() => post(`/admin/reservations/${e.id}/cancel`))
                        }
                      >
                        Cancel reservation
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            />
          </section>
        )}
        {tab === "policies" && (
          <form
            className="form-panel"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await request("/admin/policies", {
                  method: "PUT",
                  body: JSON.stringify({...policy, dailyRate:Number(rate)}),
                });

              });
            }}
          >
            <h2>System borrowing policies</h2>
            <div className="form-grid">
              <Input
                label="Maximum books per user"
                type="number"
                min="1"
                max="100"
                required
                value={policy.maxBooks}
                onChange={(e) =>
                  setPolicy({ ...policy, maxBooks: Number(e.target.value) })
                }
              />
              <Input
                label="Loan duration in days"
                type="number"
                min="1"
                max="365"
                required
                value={policy.loanDays}
                onChange={(e) =>
                  setPolicy({ ...policy, loanDays: Number(e.target.value) })
                }
              />
              <Input
                label="Daily fine rate in pesos"
                type="number"
                min="0"
                max="10000"
                step="0.01"
                required
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
            </div>
            <p className="muted">
              Existing due dates are preserved. New checkouts and renewals use
              this duration; member requests may choose up to this many days.
            </p>
            <button className="primary">Save borrowing policies</button>
          </form>
        )}
        {tab === "activity" && (
          <section className="table-panel">
            <h2>Activity log</h2>
            <p className="muted">Latest 200 library actions, newest first.</p>
            <button className="secondary" onClick={() => run(async () => {})}>
              Refresh activity
            </button>
            <Rows
              columns={["Time", "Librarian / actor", "Action", "Details"]}
              rows={activity.map((a) => (
                <tr key={a.id}>
                  <td>{new Date(a.occurredAt).toLocaleString()}</td>
                  <td>{a.actor}</td>
                  <td>{a.action?.replaceAll("_", " ")}</td>
                  <td>{a.details}</td>
                </tr>
              ))}
            />
          </section>
        )}
      </fieldset>
    </div>
  );
}

export function BookEditor({ book, onClose, onSave }) {
  const [form, setForm] = useState({
    ...book,
    numberOfCopies: book.numberOfCopies || 1,
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request(`/books/${book.id}`, {
        method: "PUT",
        body: JSON.stringify(form),
      });
      await onSave();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="form-panel editor-panel">
      <h2>Edit {book.title}</h2>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={save}>
        <fieldset disabled={busy} className="operations-fields">
          <div className="form-grid">
            {[
              ["title", "Title"],
              ["isbn", "ISBN"],
              ["author", "Author"],
              ["category", "Category"],
              ["publicationYear", "Publication year", "number"],
              ["coverImage", "Cover image"],
              ["description", "Description"],
              ["numberOfCopies", "Total copies (add copies)", "number"],
              ["expectedDate", "Upcoming arrival date", "date"],
            ].map(([key, label, type]) => (
              <Input
                key={key}
                label={label}
                type={type || "text"}
                required={[
                  "title",
                  "isbn",
                  "author",
                  "category",
                  "publicationYear",
                  "numberOfCopies",
                ].includes(key)}
                min={
                  key === "numberOfCopies"
                    ? book.numberOfCopies || 1
                    : undefined
                }
                max={key === "numberOfCopies" ? 500 : undefined}
                value={form[key] || ""}
                onChange={(e) =>
                  setForm({
                    ...form,
                    [key]:
                      type === "number"
                        ? Number(e.target.value)
                        : e.target.value || null,
                  })
                }
              />
            ))}
          </div>
          <button className="primary">Save book details</button>
          <button type="button" className="secondary" onClick={onClose}>
            Close editor
          </button>
        </fieldset>
      </form>
      <h3>Individual copies</h3>
      <p className="muted">
        Borrowed copies are changed through check-in. Save book details before
        updating a copy.
      </p>
      {(book.copies || [book.status]).map((status, index) => (
        <label className="field" key={index}>
          <span>Copy {index + 1}</span>
          <select
            disabled={busy || status === "BORROWED"}
            value={status}
            onChange={async (e) => {
              const value = e.target.value;
              setBusy(true);
              try {
                await request(`/admin/books/${book.id}/copies/${index}`, {
                  method: "PATCH",
                  body: JSON.stringify({ status: value }),
                });
                await onSave();
              } catch (e) {
                setError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {["AVAILABLE", "BORROWED", "LOST", "UNDER_MAINTENANCE"].map((s) => (
              <option key={s} disabled={s === "BORROWED"}>
                {s}
              </option>
            ))}
          </select>
        </label>
      ))}
    </section>
  );
}

export function MemberExtras({ session, books, upcoming }) {
  const [entries, setEntries] = useState([]);
  useEffect(() => {
    if (upcoming) return;
    const load = () =>
      request(`/borrow/reservations/${session.username}`)
        .then(setEntries)
        .catch(() => {});
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [session.username, upcoming]);
  if (upcoming) {
    const titles = books.filter(
      (b) =>
        b.expectedDate &&
        b.expectedDate > today(),
    );
    return (
      <section className="table-panel">
        <h2>Upcoming books</h2>
        <Rows
          columns={["Title", "Author", "Genre", "Expected arrival"]}
          empty="No upcoming books announced yet."
          rows={titles.map((b) => (
            <tr key={b.id}>
              <td>{b.title}</td>
              <td>{b.author}</td>
              <td>{b.category}</td>
              <td>{b.expectedDate}</td>
            </tr>
          ))}
        />
      </section>
    );
  }
  const waiting = entries.filter((e) => !e.claimed && !e.cancelled);
  return waiting.length ? (
    <section className="table-panel">
      <h2>Your reservations</h2>
      <Rows
        columns={["Book", "Joined", "Status"]}
        rows={waiting.map((e) => (
          <tr key={e.id}>
            <td>{e.book?.title}</td>
            <td>{e.requestedDate}</td>
            <td>
              {e.assignedUntil
                ? `Ready to collect! Visit the librarian by ${e.assignedUntil}.`
                : "Waiting for an available copy"}
            </td>
          </tr>
        ))}
      />
    </section>
  ) : null;
}
