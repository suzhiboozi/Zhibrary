# Libris — Java OOP Library System

Libris is a web application with a React/Vite/Tailwind frontend, a Java Spring Boot REST API, and a database-backed catalog.

## Easiest local setup

Install Node.js 22+, Java 21+, and Maven. Docker/PostgreSQL is not required for local development because the backend uses file-backed H2 by default.

Run the Java API in one PowerShell window:

```powershell
mvn -f backend/pom.xml spring-boot:run
```

Run the React frontend in another:

```powershell
npm run dev
```

Open `http://localhost:5173`. The Vite frontend proxies `/api` requests to `http://localhost:8080`.

The H2 database file is created under `backend/data/` and survives application restarts. It is ignored by Git.

## Project outline

```text
Libris/
├── frontend/              # React + Vite + Tailwind CSS
├── backend/               # Java + Spring Boot + JPA + H2/PostgreSQL
├── src/                   # Standalone OOP learning implementation
├── package.json           # npm run dev / npm run build
└── README.md
```

## What Maven is for

Maven is the Java equivalent of npm: it downloads Spring Boot, JPA, H2, and PostgreSQL libraries, compiles the backend, runs tests, and starts the application. Maven is not the database and does not need to be hosted.

## Supabase later

Supabase is hosted PostgreSQL. You can switch from local H2 without rewriting the Java code by setting environment variables before starting the backend:

```powershell
$env:DB_URL = "jdbc:postgresql://db.<project-ref>.supabase.co:5432/postgres?sslmode=require"
$env:DB_USER = "postgres"
$env:DB_PASSWORD = "your-supabase-database-password"
$env:DB_DRIVER = "org.postgresql.Driver"
$env:DB_DIALECT = "org.hibernate.dialect.PostgreSQLDialect"
mvn -f backend/pom.xml spring-boot:run
```

Never put the Supabase database password in React code or commit it to Git. Keep it in the Java backend environment. The PostgreSQL driver is already included in `backend/pom.xml`.

## OOP concepts

The Java source demonstrates encapsulation, inheritance, abstraction, polymorphism, interfaces, repositories, and service-layer business rules. The Spring backend uses a controller → service → repository → database flow.

## Backend persistence tests

Run `mvn -f backend/pom.xml test`. The integration suite calls the HTTP controllers
and then reads records back from repositories to verify inventory, loans, returns,
overdue fines, waitlist entries, and catalogue changes. It also checks rejection
of unavailable books and borrowing above the configured limit, and verifies that
repeating a return does not charge twice.

Tests use a separate in-memory H2 database (`library-test`) with create/drop
schema management. They do not modify your saved local library database. In the
running app, successful writes refresh the catalogue and loan history; admin
summaries refresh when catalogue data refreshes. Restart the backend after Java
source changes. The Vite development server proxies `/api` to port 8080.

## Frontend checks and authentication

Run `npm --prefix frontend ci` once, then `npm --prefix frontend test` and
`npm --prefix frontend run build`. Frontend interaction tests cover failed and
offline login, registration, header navigation, search, book creation, returns,
fine updates, due dates, image fallback, duplicate clicks, and session restoration.
The backend suite also covers role/ownership permissions, validation, password
privacy, duplicate ISBNs/waitlists, and concurrent circulation operations.

Sign-in now creates a server session. Refresh restores it; sign-out invalidates
it. Failed logins and backend outages never grant access. New passwords are
hashed; existing local plaintext passwords migrate after successful sign-in.
The seeded local demo accounts remain `admin / admin123` and
`member / member123`. Cookies are HttpOnly and SameSite=Strict for local use.
Catalogue writes and admin routes require librarian access. Members can manage
only their own loans. A book with circulation history cannot be deleted, and
active loans must be returned before changing inventory status.

The separate console OOP example can be checked without the web database:

```sh
mkdir -p /tmp/libris-console-check
javac -d /tmp/libris-console-check src/Main.java src/model/*.java src/repository/*.java src/service/*.java src/ui/*.java tests/ConsoleRegression.java
java -ea -cp /tmp/libris-console-check ConsoleRegression
```

## Member return schedules

Before submitting a borrowing request, members choose a duration or an exact
return date within the current policy (seven days by default). The backend
enforces the same limits. Durations start on approval; exact dates stay fixed
and must still be in the future on approval. Librarians see the requested
schedule before approving or rejecting and configure limits in Policies.
Existing active loans retain their assigned due dates.

## Librarian approval for borrowing

Members now choose **Request to borrow**. The request is saved as PENDING without
checking out the book or assigning a due date. Members can track pending and
rejected requests on their overview and reading shelf. Duplicate pending requests
for the same member and book are blocked.

Librarians open **Approvals** to approve or reject requests. Approval rechecks
availability, the configured loan limit, outstanding fines, and overdue loans. It then
creates the active loan and assigns a due date using the member’s selected return schedule. A duration starts on approval; a specific date stays fixed. Approval is safe to retry without creating another
loan. Rejection creates no loan. Pending requests do not reserve a book; when
several members request the same copy, only one can be approved while it is
available. Existing loans and their due dates are preserved.

## Librarian fine management

Open **Fines** in the librarian header to save the daily overdue rate (default
10 pesos, allowed 0–10,000 with up to two decimal places). A rate of zero disables
daily overdue charges. Return processing computes max(0, return date minus due
date) times the saved daily rate. The due date itself is not an overdue day.
Rate changes apply at return time and do not rewrite fines already assessed.

The calculator previews a fee from a due date and actual or planned return date
without charging a member. For returned loans, librarians can adjust the assessed
fine (including a zero-peso waiver) with a required reason. The adjustment changes
the member’s outstanding balance by the difference and records the old fine, new
fine, reason, librarian, and timestamp. Reapplying the same amount does not charge
or waive the balance twice. Members cannot change rates or adjust their own fines.

## Library requirements update

**Project title:** Libris — Zhibrary Library Management System

**Description:** A library portal for members to browse and request books, and for
librarians to manage physical copies, circulation, reservations, accounts, fines,
and borrowing rules.

The entry page includes separate User and Admin/Librarian buttons. Staff sign in
with their email address (local demo: `admin@libris.local` / `admin123`). Members
continue to use their username. Registration includes first, middle, and last
name, email, username, and password; middle name remains optional.

New workflows:

- **Collection:** Edit book metadata, optional descriptions and arrival dates,
  add copies under one ISBN, and change each available/lost/maintenance copy
  separately. Borrowed copies must go through check-in. Existing catalogue
  entries and loans retain their original single copy. Counts and the overview
  chart now count physical copies.
- **Circulation:** Check out using ISBN and borrower ID. Check in as good,
  damaged, or lost, with an optional damage/loss fee in addition to overdue fees.
  Renew current loans when the member is in good standing and nobody is waiting.
- **Reservations:** Return processing assigns available copies in queue order.
  Members see an in-app ready-to-collect notice; collection is held through the
  displayed deadline, three days after assignment. Unclaimed holds expire after
  that date; the next reader is assigned automatically. A background job checks
  every minute. Librarians can cancel reservations. Email delivery is not used.
- **Members:** Borrower IDs, suspension/restoration, and full borrowing history.
  Unpaid fines and overdue books automatically restrict further borrowing.
- **Fines:** Record payments and balance waivers with a required reference or
  reason. These reduce the outstanding balance and create an activity record;
  the original assessed loan fine remains in history. This records payments
  received by staff and does not process online payments.
- **Policies:** Set maximum concurrent books, loan duration, and daily overdue
  rate. Existing due dates remain unchanged. Member-selected return schedules
  must fit the configured duration.
- **Activity:** Latest 200 recorded checkouts, returns, book changes, renewals,
  account changes, reservation assignments, policy changes, payments, and waivers,
  ordered newest first. Events from before this update are not reconstructed.
- **Member catalogue:** Sort by title, author, or genre. Upcoming titles have a
  separate list and cannot be checked out before their announced arrival date.

Book deletion continues to protect books with circulation or reservation history.
Use individual copy status for those books. Copy counts can be increased; existing
copy identities are preserved rather than removed.

Run `npm --prefix frontend test`, `npm --prefix frontend run build`, and
`mvn -f backend/pom.xml test` to check the app. The new operations tests cover
independent copies, condition fees, queue priority, renewals, borrowing limits,
payments and waivers, suspension, editing inventory, and upcoming books.

## Regression checks and test-branch CI

Pushes to `test-branch` run frontend tests, a production build, backend tests,
and connected UI workflows in GitHub Actions. The connected workflows drive the
React controls through registration, approval, checkout/renewal/return, book
editing and deletion, condition fees, payments/waivers, member status, policies,
and reservations against a real API with a separate in-memory database.

To run connected checks locally, start a **fresh isolated backend** in one terminal:

```sh
mvn -f backend/pom.xml spring-boot:run '-Dspring-boot.run.arguments=--server.port=8082 --spring.datasource.url=jdbc:h2:mem:ui-integration'
```

Then run in another terminal:

```sh
LIBRIS_INTEGRATION_URL=http://127.0.0.1:8082 npm --prefix frontend test -- src/Workflow.integration.test.jsx
```

These four connected tests are intentionally skipped by the regular frontend
command unless the integration URL is set. Restart the isolated API for each run;
the workflows create test accounts and change test inventory. They never use the
saved library database.

Policy settings and the daily fine rate now save in one transaction. Payment and
renewal requests from the UI retain a request ID when retried after a network
failure, preventing duplicate balance deductions or repeated due-date extensions.
Reservations distinguish physically available copies from copies already held
for other readers. Invalid request fields return client errors, and multi-copy
status changes use the individual-copy editor.
