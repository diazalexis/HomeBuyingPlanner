# Home Planner

Plan a home purchase, then keep using the same plan to run the house. It is a static page with no accounts, no server and no build step.

[Open the planner](https://diazalexis.github.io/HomeBuyingPlanner/)

## Before closing

- **Purchase:** price, loan, points, builder incentive and deposits, added up to the cash you need at closing and the monthly payment.
- **Cash plan:** month-by-month cash through closing and beyond, including the gap before the first mortgage payment. Type a real balance over any forecast and the later months update.
- **Budget:** take-home pay and spending for two people, with the housing payment added for you.
- **Projects:** furniture, blinds, appliances and renovations. Anything with a month comes out of the cash plan.
- **To-do:** a checklist whose dates follow your closing date.

## After closing

Choose **Record closing** and copy the figures from your Closing Disclosure. They replace the estimates everywhere, and the planner switches to its after-closing layout:

- **Overview:** equity, next payment, cash, the lowest month ahead and what is due soon.
- **Loan:** balance and payoff date, extra payments, a refinance check and an escrow check.
- **Upkeep:** recurring maintenance with calendar reminders (`.ics`), warranty end dates and a list of problems for the builder.

Before you close, the overview can preview this layout using your plan. Recording closing can be undone.

## Your data

- Everything is saved in your browser as you type. Nothing is uploaded.
- Browser storage can be cleared, and it does not follow you to another device. Use **Export** to keep a backup and **Import** to load it.
- Files exported from every earlier version still import.
- **Do not commit exported files.** They hold personal finances and this repo is public. `.gitignore` skips the default file names.

## Files

```text
index.html            page shell
styles.css            styles, light and dark
model.js              all calculations and the file format, with no page code
app.js                screens, editing and saving
tests/model.test.js   run with: node --test
```

To use it offline, download the folder and open `index.html`.

## Notes

For personal planning only. It is not financial, legal, tax or lending advice. Property tax defaults (35% assessment ratio, 3.66% rate) are only estimates. Replace them with figures from your lender, county and insurer.
