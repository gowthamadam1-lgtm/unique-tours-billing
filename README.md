# Unique Tours billing

Billing website for Unique Tours and Travels. Staff sign in with an email and password. Bills, customers and rates are kept in Supabase, never in this repository.

- `app.js`, `core.js`: screens, billing rules and the bill layout
- `cloud.js`: sign in, storage and backup
- To add staff: create the user in Supabase Authentication, then add the email (lower case) to the `staff` table.
