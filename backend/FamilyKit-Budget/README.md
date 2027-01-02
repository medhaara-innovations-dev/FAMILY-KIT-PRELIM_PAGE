# FamilyKit Budget service

Lambda `familykit-mumbai-budget` with its own table and private bucket, on the existing personal HTTP API (`u3ikvf75o4`) with the Cognito JWT authorizer. Routes are listed in [API contracts](../../docs/08-API-CONTRACTS.md#budget), the design in the [decision](../../docs/decision.md#budget-individual-and-family-expenses).

## Records (`userId`, `recordId`)

| recordId | Fields |
|---|---|
| `EXPENSE#<date>#<uuid>` | `expenseType` (individual, family), `expenseMember` (`memberId`, `name`, and `userId` when the member has an account), `category`, `title`, `amountPaise`, `notes`, `attachment`, `enteredBy`, `paidBy`, `visibility` (private, member, family), `createdAt`, `updatedAt` |
| `BUDGET#<month>` | `amountPaise` from that month on (0 removes it), `updatedAt` |
| `ACCESS#<connectionId>` | `individual` (default off) and `family` (default on): what this user lets that connection see |

`userId` is always the person who entered the record, and only that person can change it. Attachments are in `files/<userId>/`; uploads wait in `pending/` and are removed after a day if the expense is not saved.

## Who can see an expense

`visible_to()` in [lambda_function.py](lambda_function.py) is the only rule. Besides the person who entered it, only the live connected account can see an expense, and only if it is about them, or a family expense while `family` is on, or another individual expense while `individual` is on. Hidden expenses are left out before the answer is sent, so app totals cannot reveal them.

## Test and deploy

```
python -m unittest discover -s backend/FamilyKit-Budget/tests
python scripts/deploy-mumbai-budget.py --dry-run
```

Run the script without `--dry-run` only after owner approval. Deploy the service before the app.
