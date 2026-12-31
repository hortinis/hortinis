# Garden walk

Garden walk opens on a growing space. A gardener standing at the Patio container can see the basil, check its soil, or record watering without finding the planting in a separate list. Tasks is the short detour for deciding what needs attention across the garden. Returning to the walk brings the gardener back to the same space.

This reference is a rough draft of the flow and interface, not a specification. Its navigation, labels, screens and examples can and should be challenged. Before implementation, each feature gets a design approved by the owner, designed for mobile first, with a desktop version that may be completely different. That design replaces this reference for the feature. The workflows and outcomes in the [implementation plan](../../development/garden-walk.md) still apply unless the owner changes them.

## Open the interactive maquette

Open [Garden walk](garden-walk.html?layout=rounds) to start at a growing space, just like the private Site’s Garden walk link. To try the Site’s ordinary entry point, download [the standalone HTML file](garden-walk.html) and open it in a browser. A fresh visit without a layout parameter starts in **Focused**. Subsequent visits reopen the layout you chose. You can also select **Garden walk** in the Layout menu. In a local checkout, opening the [original maquette entry](../../../work/garden-and-planning-maquette.html) takes you straight to Garden walk.

The file embeds the screens, styles, icons, photographs and credits. Resize the window to switch between the phone bar and desktop sidebar. Colors follow the browser’s light or dark appearance, as they do on the Site. Compare the two at the same width and with the same appearance setting. On a phone, choose **Next space → Tasks → Garden walk → Log crop work** to try the return to the Patio container. The hosted Site and the file each store demo edits in their own browser storage. To compare the same edited fictional garden, download its backup under **Records → Gardens and backups**, then preview and restore that file in the offline maquette. External evidence links can be followed when online.

Use the maquette to understand the intended workflows and as a starting point for each feature design. Its destinations, labels and screens are proposals, and a feature design can replace any of them when a gardener can complete the workflow more easily. The screenshots below give stable comparison points even after the demo garden has been edited.

## Design source

| Reference     | Pinned value                                                                             |
| ------------- | ---------------------------------------------------------------------------------------- |
| Sites project | `appgprj_6b0077bf81488191a150a37f82943da6`                                               |
| Saved version | 34 · `appgprj_6b0077bf81488191a150a37f82943da6~appgver_a3e413b01a488191902c978b5f5ac1f3` |
| Source commit | `b1b0fbc2c6e13efa915b4cdc8aed32b072b170a9`                                               |

The screenshots are Chromium viewport captures of that commit, using its fictional Home garden, in light mode on 28 November 2026. The implementation target is **Garden walk**. The private link selects it with the older internal value `rounds`. The Layout selector also offers Focused and Classic for design comparison. [Private maquette](https://hortinis-cultivation-maquette.gauzysnail256.chatgpt.site/?layout=rounds) · [Angular implementation plan](../../development/garden-walk.md)

## Start at a space

![Desktop Garden walk with the sidebar, East bed, a freeze warning and the radish planting](screenshots/desktop-walk.png)

The desktop frame (1366 × 900 above) keeps the sidebar visible while the main column scrolls. Read the garden name, page heading, space selector and **Next space** in that order. The forecast strip belongs to the whole garden. The dark green header below it names the visited space, gives its position in the walk, and holds **Log work here**. Each active planting underneath has its own label, description, **Log crop work**, and **Check conditions** when checks apply.

Choose a space directly or use **Next space** to cycle through stops and wrap to the first. Closed plantings leave the walk. Unassigned active plantings have a separate stop. An empty bed offers **Add a planting**. A garden with no stops offers **Set up a space**. With fewer than two stops, Next space is disabled.

| Second space on a phone                                                                                           | Menu opened from the bottom left                                                                               |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| ![Patio container, space two of two, with Basil and a fixed three-button bar](screenshots/phone-second-space.png) | ![Left navigation drawer showing Garden, Tasks, Planning and Records destinations](screenshots/phone-menu.png) |

At phone width (390 × 844 above), the fixed bottom bar reads **Menu**, **Garden walk**, **Tasks**, left to right. Menu opens a scrollable drawer from the left. Close, Escape or selecting a destination dismisses it. Garden walk returns to the last space visited during this session. Tasks opens **Today's tasks** with **Recommendations** one tap away. Both shortcuts remain visible after scrolling. The pin uses the drawer through 759 CSS pixels and a persistent sidebar from 760 pixels. The sidebar and drawer use the same groups and mark the current destination.

## Navigation map

```text
Garden walk → selected space → next space or choose a stop
              ├─ Log work here → activity → space-scoped record
              ├─ Planting → Log crop work → activity → planting-scoped record
              ├─ Planting → Check conditions → Recommendations
              └─ View forecast → affected plantings → Add task

Tasks → Today's tasks → Recommendations → act now, schedule or respond
Garden walk shortcut → last visited space

Menu on phone / sidebar on desktop
  Garden   → Plantings · Garden spaces · Sowing checks
  Tasks    → Today's tasks · Recommendations · Coming up · Manage tasks
  Planning → Crop projects · Draw and position · Season proposal · Seeds and seedlings
  Records  → Activity history · Gardens and backups
```

## Record work where it happened

1. **Log work here** starts with the bed as the target. **Log crop work** starts with that planting. Choose an activity in Care, Planting and harvest, or Other garden work. The form names the target so the gardener can check it before saving. General work can be assigned to the whole garden, a space or a planting.
2. Enter the date performed, optional minutes and notes. Watering also accepts litres. A harvest check or problem/recovery entry can open a crop-specific follow-up. Saving ordinary work from the walk returns to the visited space. **Records → Activity history** shows the dated entry and its target.
3. If the crop is missing, choose **Planting → Add a new crop…** in the target picker. Select the crop and optional variety. The add flow opens in **Already happened** mode. Sowing, transplanting and planting out use the corresponding planting activity. For care such as watering, creating the planting resumes the pending work with the new target selected.

![Watering form with Basil in Patio container preselected and half a litre entered](screenshots/phone-watering.png)

**Phone round trip.** Visit the second space, Patio container, and note its Basil planting. Tap Tasks, scroll through today's list, then tap Garden walk. Tap **Log crop work → Watering** beside Basil. The form already names Basil in Patio container. Save the activity without selecting the space again. This sequence was exercised with six fictional due tasks in the pinned source.

## From catalog guidance to today's work

Recommendations are the main entry point for creating tasks. **Today's tasks** groups overdue and due-today work, including due reminders and checks. **Coming up** shows future and undated work. **Manage tasks** has Upcoming and Completed filters and a secondary **Add a custom task** action.

1. **Understand the suggestion.** Read the planting and space, proposed action, reason, evidence scope and named source. Some suggestions follow a recorded stage or sowing date. Others first ask **What do you see today?** For example, on Basil, choose **Check conditions → Soil near the roots → Dry → Show recommended work**. The watering card shows the dated observation alongside general vegetable-garden guidance. An unanswered check gives no evidence that the soil is dry.
2. **Accept or record.** **Add to upcoming** creates one open planting task, initially undated. **Edit task** can give it a due date. A care card can lead with **Record watering** and put **Add to upcoming** under **Other responses**. The direct recording path fixes the planting and connects the work entry to the recommendation. Basil harvest checks ask for an observation or harvest outcome.
3. **Defer or dismiss.** Under **Other responses**, **Remind me later** takes a future date. The suggestion returns when due. **Doesn’t apply here** dismisses it for this planting and condition. **Reminders and dismissed suggestions** allows **Show suggestion now** or changing a reminder date. Rechecking the same open condition retains its reminder.
4. **Complete.** **Already done** records a completion date without scheduling. On an accepted task, **Mark done** records the date or opens the applicable work form. Completed tasks appear in Manage tasks and the history reflects the work once. The pin offers **Undo completion** for an eligible response without linked logged work. A fresh observation after resolution can justify a new suggestion.

![Recommendations scrolled to Basil with the observed dry soil, general evidence source, Record watering and Other responses](screenshots/desktop-recommendation.png)

**Evidence follows its subject.** In the crop picker, tomato watering, feeding and light requirements are labeled general tomato guidance. Sun Gold's climbing habit has a variety source and can prompt a support check. A gardener's favorite from last season is personal history. Where habit, site light or variety details are missing, the picker exposes the gap, allows a crop without a variety or a personal variety, and leaves unsupported fit unknown. A crop photograph or general care paragraph cannot establish a cultivar trait. The pin supplies example rules, sites and history. The Angular app needs admitted catalog evidence and actual local observations to produce those explanations.

## Forecast warnings

> The approved Garden walk milestone 4 design replaces this section; its decisions are listed under [milestone 4](../../development/garden-walk.md#4-create-a-precaution-from-a-manual-forecast). The main differences: the forecast line on the walk and Tasks is the only entry point, and with no forecast it opens the form. Frost-sensitive plantings come from the catalog's `frost_sensitivity`, so the crop list below is a test fixture; with the current catalog, tomato and basil are not known. Hardy plantings get no task, and heat lists every planting by space. The example is a frost for tomorrow that is never saved and cannot add tasks, so there are no **Sample ·** tasks. Hortinis adds no advice and does not guess which plantings are under cover. The thresholds and due dates in the table still apply.

**View forecast** is available from Garden walk, Today's tasks and Recommendations. It shows the source, date, low and high in °C, reason for each alert, affected planting and space, and an explicit **Add task** for each match. A new garden asks for a forecast. The fictional Home garden starts with **Sample forecast**. Its freeze, heat and mild examples roll forward to tomorrow. **Enter my forecast** accepts a local date from today through seven days ahead and requires the high to be at least the low. Saved values are scoped to the active garden. This design uses local input and labeled samples only.

| Trigger in the pin                 | Affected plantings                                                                                                                        | Task after the gardener chooses Add task                                                           |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Low ≤ 0 °C, including exactly 0    | Open basil, tomato, cucumber, pepper, eggplant, squash and pumpkin plantings. The sample matches crop names and asks about exposed crops. | Protect before freezing weather, due the day before the forecast or today if that date has passed. |
| High ≥ 32 °C, including exactly 32 | All open plantings in the garden. The warning calls for checking root-zone moisture.                                                      | Check soil moisture on the forecast date. Watering depends on what the gardener finds.             |

Both alerts can apply to one forecast. With no matching planting, the dialog gives general advice. With no threshold crossed it reports **No freeze or heat alert**. Adding disables the matching action for that planting, source mode, warning type and date. Sample tasks carry a **Sample ·** prefix. After the local forecast date passes, an entered forecast shows **Forecast needs updating** and stops offering alerts. Previously added tasks are separate garden records. Expiry does not erase completed work.

![Desktop forecast dialog showing a labeled sample freeze, affected Basil in Patio container, Add task and the general guidance source](screenshots/desktop-forecast.png)

## Secondary tools

| Need                          | Destination from Menu or sidebar                                           | Action and result                                                                                                                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Change garden or recover data | Records → Gardens and backups                                              | Select or add a garden. Expand **Backup and restore this garden** to download its records or preview a backup file, compare counts and confirm replacement of the current garden.                        |
| Inspect beds and occupancy    | Garden → Garden spaces                                                     | List spaces, current occupants and the garden plan. Use Plantings for active and past crops, or Sowing checks for the next observation.                                                                  |
| Design the garden visually    | Planning → Draw and position → Draw or edit a space                        | Set garden dimensions and draw a rectangle or enter its coordinates and dimensions in metres.                                                                                                            |
| Position and schedule a crop  | Planning → Crop projects, then Draw and position → Position a planned crop | Add a project, choose a drawn space, tap or enter a point, set the date window and save. Projects can wait for occupants to clear.                                                                       |
| Plan for a household          | Planning → Season proposal → Plan a season                                 | Enter household size, meals, harvest weeks, local start and available area. Review editable quantities, varieties, spaces and sowing dates. Resume a draft and apply the reviewed rows to Crop projects. |
| Prepare seeds and seedlings   | Planning → Seeds and seedlings                                             | Compare planned needs with stock on hand, record an exact, approximate or unknown balance, and review variety substitutions. Record use when the planting actually happens.                              |
| Find recorded work            | Records → Activity history                                                 | Group by date, crop or variety, space, or garden. Filter to a garden or show all gardens.                                                                                                                |
| Give season feedback          | Garden → Plantings → active crop or Past plantings → Season feedback       | For a supported crop and year, record outcome, taste, household sufficiency, timing and partial or complete measured yield. A complete total also needs the actual amount planted.                       |
| Compare years                 | Planning → Season proposal → Compare seasons                               | Select two recorded years. Read each crop by variety and space, see missing reviews and partial totals, then start or resume a proposal.                                                                 |

The approved milestone 5 design replaces Crop projects and Draw and position with one **Plan** page, in the drawer and the sidebar. It sets the garden size, places spaces, plans crop projects and shows what each space holds ([milestone 5](../../development/garden-walk.md#5-place-and-schedule-a-crop-project)).

The approved milestone 7 design replaces Season proposal with a **season draft**, opened from the Plan page: the gardener lists crops, sees estimates from catalog yields and spacings, and creates their crop projects. The household calculation was cut, and so was the whole of Seeds and seedlings, with its stock and variety substitutions ([milestone 7](../../development/garden-walk.md#7-draft-a-season-with-amounts-and-estimates)). Compare seasons is planned for milestone 12.

The approved milestone 8 design adds to that draft instead of restoring the maquette's proposal: the gardener chooses several crops from one list, **Fill in the draft** fills only what is empty, and each filled or empty value says why. The Plan page gains the sun of each space and the last spring frost ([milestone 8](../../development/garden-walk.md#8-plan-a-season-automatically)).

## Limits of the reference

The captures use the saved version's local source. Browser checks covered the phone round trip, recording against a newly added planting with no variety, deferring and restoring a recommendation, dismissing it, accepting it and completing it. An entered forecast at exactly 0 °C and 32 °C showed both alerts. Reopening it the next day showed expiry and offered no new task. The secondary destination links were opened in the browser. Their detailed planning and restore behavior was traced in the pinned source. The pin remembers a stop while navigating. It gives no durable resume contract across a reload or a garden switch. Its hard-coded crop eligibility, sample yields, date offsets and household estimates illustrate the flow. Its screens show one phone and one desktop arrangement of the same design; the app's desktop version may differ completely. Decisions about their use in the app are recorded in the [implementation plan](../../development/garden-walk.md).

The maquette displays resized WebP thumbnails. The radish photograph is by Steffen Bauer (saatpilot.de). [Original photograph](https://commons.wikimedia.org/wiki/File:Raphanus_sativus_Saxa_2_%28radish%29,_harvested_roots_%28SaatPilot%29.jpg) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

The basil photograph is by Paul Goyette. [Original photograph](https://commons.wikimedia.org/wiki/File:Basil_leaves.jpg) · [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/)
