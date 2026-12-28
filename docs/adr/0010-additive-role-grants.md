# Additive Role Grants

Status: accepted

Every Staff can add a Task, and only its Creator can edit it. Beyond that there is no ladder of roles: an Admin gives Role Grants to individual Staff, a Staff can hold several, and each grant covers one area. An Admin manages Staff, grants and settings, a Schedule Manager edits every Task, and a Leave Approver comes from the Approval Routes. An Admin who is not also a Schedule Manager cannot edit another Staff's Task.

## Considered Options

- **Separate grants that add up (Selected):** The person who looks after the schedule is not the person who administers the system, and neither needs the other's power.
- **A ladder of staff, admin and super admin:** Simpler to explain, but it would hand the schedule to every Admin and give the Schedule Manager no place without making them an Admin.
- **Rights from a Position or an Assigned Position:** Follows the organization chart, but both are free text for display and change without anyone meaning to change access.

## Consequences

- Being an Assignee gives no right to edit the Task. Only the Creator and a Schedule Manager have it.
- All permission rules live in one module, with a test for each row of the permission table. Hiding a button in the page is not a control.
- The first Admin comes from the import of the Legacy System's administrators, or from a command the System Owner runs, never from the order in which Staff sign in.
