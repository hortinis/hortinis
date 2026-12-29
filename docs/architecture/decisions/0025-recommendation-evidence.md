# ADR-0025: Recommendation evidence contract

- Status: Accepted
- Date: 2026-12-08

## Context

Garden walk milestone 3 turns a gardener's check into suggested work, starting with a soil check
that can lead to watering, then emergence and harvest checks for sown and planted crops. The
internal plant catalog cannot drive these suggestions on its own. None of its cultivation rules
can be evaluated against a soil observation. Watering advice is the `watering_guidance` plant
fact: steps with a role, localized guidance, an optional stage, a free-text observation trigger,
conditions, amounts, a source setting and qualifications. Most facts are on plant concepts and
a few on cultivars, and some crops have none. Localized text is either an English and French
pair or a plain string recorded in one language. Each fact names its evidence references, the
source behind them, its content review and its cultivation context.

The catalog is also replaced and rolled back independently of garden data
([ADR-0014](0014-plant-catalog-distribution.md)), and the current releases are internal previews
not yet cleared for commercial use. A suggestion's explanation must stay readable and traceable
after such changes, so that a cleared release can replace it later.

## Decision

### What Hortinis evaluates

- Hortinis owns each check's logic and decides when a check applies. The catalog only supplies
  the evidence shown with it.
- The app evaluates only the gardener's observation and, from Garden walk milestone 3
  subsession 3 on, germination time (`germination_profile` duration) and time to harvest. Later
  milestones add the forecast and `frost_sensitivity`
  ([forecast precautions](#forecast-precautions)), the next occurrence of a window whose dates
  the gardener asks to use ([catalog cultivation windows](#catalog-cultivation-windows)),
  yield and spacing ([season estimates](#season-estimates)) and what fills in a season draft
  ([automatic planning](#automatic-planning)). The
  watering check evaluates the "Soil near the roots" observation alone: Dry opens a suggestion,
  Moist and no check do not.
- Apart from these, catalog guidance is shown as written and never evaluated: stage, observation
  trigger, conditions, amounts and their timing, intervals, applicability, source setting,
  cultivation context and qualifications. Guidance is never filtered by setting. A space has no
  type; the gardener can say how much sun it gets, which only automatic planning uses.
- Apart from the labelled rules of automatic planning, Hortinis adds no advice of its own. With no catalog, a crop named by the gardener or no
  guidance, the explanation says so and the suggestion rests on the observation alone.
- The yield and spacing review artifact is not used.

### Evidence items

- **Subject chain.** For a planting, Hortinis reads the active snapshot's watering guidance on
  its catalog variety (scope `variety`), on its catalog crop (scope `crop`) and on the crop above
  a growing type through `parentPlantConceptId` (scope `broader-crop`). The explanation keeps
  these three apart from the gardener's dated observation. A crop the gardener named has no
  catalog evidence; a subject missing from the active snapshot has no guidance.
- **Garlic's time to harvest.** A time counted from `planting` counts for a planted planting. The
  240 days of garlic are for autumn planting, so garlic planted in February or March, which takes
  about 120 to 150 days, is asked about late; the explanation shows the catalog's text on this.
- **Eligible facts.** Active `watering_guidance` facts whose content review is not rejected or
  superseded.
- **Contents.** Each item carries its fact and subject IDs, the subject's names, each step's
  text as recorded (a language pair or one string), the stage, setting, context and
  qualifications, its source, its review status and the catalog release.
  Watering guidance, harvest guidance and `days_to_first_harvest` facts leave out the notes of
  their cultivation context (`observation.qualifications`), which are curation notes. Watering
  guidance shows its own qualifications and `days_to_first_harvest` its qualifier; harvest
  guidance has no such field. A real limit belongs in a field that is shown: the fact's text,
  conditions or setting, or the context's growing system, soil or container, or production
  setting. Frost and germination facts keep their context notes, which hold limits their values
  cannot.
- **Source label.** The link text is the host of the URL in the source's name without `www.`
  (for example `biaugerme.com`), linked to that URL. A source with a real name keeps it and
  links its homepage when it has one. Guidance is not filtered by site.

### Responses and saved evidence

- Before a response, the explanation is read live from the active snapshot. When the gardener
  responds with a task, a watering or a dismissal, the response keeps a copy of the evidence
  with the observation, every text in both languages or as recorded, and the release. The task's
  "Why this task" stays readable after a language switch, a catalog replacement or a rollback.
- Suggestion episodes are stored in the garden-owned `suggestion` table with a deterministic key
  made of the garden, planting, check and episode number. Every write checks the episode's state
  in one IndexedDB transaction, so a second accept, a retry or a second tab never creates a
  second task.
- A dismissal is stored per planting and check, with its evidence copy, until the gardener
  restores it.
- An episode is open, reminded, accepted, settled or closed. A watering of the planting or its
  whole space dated on or after the latest Dry check settles an unanswered episode. An accepted
  episode waits for its task: only Mark done on that task settles it, and a plain watering does
  not. While the task is open, a new Dry check counts in that episode instead of opening another.
- The check itself is an `activity` entry of the planting, so history, delete and Undo work as
  for other entries. Dry entries, the watering that settles a suggestion and the task made from
  one name the suggestion.

### Forecast precautions

From Garden walk milestone 4 on, a forecast the gardener enters can lead to precaution tasks.

- **What Hortinis evaluates.** Only the gardener's forecast for one day (a low and a high in
  °C, entered by the gardener on a given day, one current forecast per garden), Hortinis's own
  two thresholds and the catalog's `frost_sensitivity`. Frost applies when the low is at or
  below 0 °C, heat when the high is at or above 32 °C; both can apply. A forecast whose date
  is before today has expired and has no alerts. Hortinis's example forecast is evaluated
  against the garden's plantings, is never saved and cannot add tasks.
- **Frost matching.** For each planting, Hortinis reads eligible `frost_sensitivity` facts
  (active, content review not rejected or superseded, and not superseded through
  `supersedesFactIds` by another eligible `frost_sensitivity` fact) on the subject chain above: variety, then crop,
  then broader crop. The nearest decisive fact wins: `sensitive` lists the planting as
  frost-sensitive with that evidence item, `hardy` names it as hardy with no task offered. At
  one level, `sensitive` wins over `hardy`. `unknown` and `tolerant` decide nothing and the
  next level is read. With no decisive fact, a crop the gardener named, a subject missing from
  the snapshot or no catalog, the planting is listed with its frost sensitivity not known. A
  planting whose task for the forecast date is already added stays listed with it, even when
  the catalog now classes it as hardy. Heat lists every planting with no catalog evidence.
  The evidence of the checks above ignores `supersedesFactIds`; season estimates and automatic
  planning follow it too.
- **Never inferred.** Spaces have no type and Hortinis never guesses whether a planting is
  under cover; the screens say so. Catalog `temperature_guidance` is not used. The task names
  the precaution only ("Protect from frost", "Check soil near the roots") and adds no advice.
- **Precaution key.** A precaution task is stored in the garden-owned `precaution` table under
  a deterministic key made of the garden, planting, warning and forecast date, written in one
  IndexedDB transaction with its task. A second tap, a retry or a second tab gets the task
  already added; reopening, recalculating or editing the forecast never creates work.
  Deleting the task, moving it to another planting or removing the planting deletes its
  precaution and frees the key; a done task keeps it. A task is added only while the stored
  forecast is still the one the gardener saw.
- **Saved copy.** The precaution keeps a copy of the forecast (date, low, high, entered on),
  the threshold that applied, the due date, the planting's crop and variety and, for frost,
  the evidence item it was listed with or the reason its sensitivity was not known, every
  text in both languages or as recorded, and the release. The task's "Why this task" stays
  readable after the forecast is replaced or expires, a language switch, a catalog replacement
  or a rollback.

### Catalog cultivation windows

From Garden walk milestone 5 on, the crop project form and the project show the catalog's
sowing and planting windows.

- **Shown as written, never judged.** In this list, Hortinis does not compare a window with the
  garden, its region or the project's dates, does not filter windows by region or growing system,
  and makes no "time to sow" suggestion. Only [automatic planning](#automatic-planning) works out
  dates from windows. Each window shows its regions (the geographic contexts its
  cultivation context names), growing system, qualifications, scope, subject names, source,
  review status and release. A calendar window that runs over the year end is shown as
  written.
- **Use these dates.** From milestone 7 on, the gardener can take the dates of a calendar window
  for a project or a season draft. Hortinis then works out the window's next occurrence: the
  earliest one that has not ended today, with its year. 29 February becomes the 28th in a common
  year. The dates stay editable, no window is picked for the gardener, and a conditional season
  has no dates to use.
- **Subject chain.** As for evidence items: the catalog variety (`variety`), the catalog crop
  (`crop`) and the crop above a growing type (`broader-crop`), in that order. A crop the
  gardener named, a missing subject and no catalog each say so; the crop can still be planned.
- **Eligible rules.** Active `cultivation-rule` records whose content review is not rejected
  or superseded and that no other eligible rule supersedes through `supersedesRuleIds`, with a
  sowing or planting action (`sow_indoors_or_undercover`, `establish_outdoors`, `direct_sow`,
  `transplant`, `start_indoors`, `plant`).
- **Timing kinds shown.** A `calendar-date-window` (day and month start and end), and a
  `conditional-season` with its season, conditions (observations as written, reliable air
  temperature and soil temperature thresholds) and limitations. A conditional season applies
  to its exact subject only, so it is not shown for a broader crop.
- **Left out.** Harvest windows, windows relative to a frost date or a previous harvest
  (`relative-day-window`), lone `soil-temperature-threshold` timings, calendar month windows
  and growing degree days: they need dates or measurements of the garden, which this list does
  not evaluate. Automatic planning uses the windows relative to the last spring frost, which stay
  out of the list. In release 2026.12.1-internal this leaves out 13 of 113 rules: 10
  harvest windows, 2 relative to the last spring frost and 1 soil temperature threshold.

### Season estimates

From Garden walk milestone 7 on, a season draft estimates seeds or plants, area and harvest from
the one value the gardener enters for a crop.

- **What Hortinis evaluates.** Only yield and spacing arithmetic on the gardener's entry. Plants
  per m² are 10 000 divided by the distance in the row times the distance between rows, in cm.
  Area is a number of plants divided by that density, and harvest is area times yield; the reverse
  gives area and plants from a harvest. Ranges combine by their extremes, are never averaged and
  are rounded only for display.
- **Seeds are not plants.** An area or a harvest gives plants left growing, never a number of
  seeds. An area from a number of seeds counts every seed as a plant, and the screens say so.
- **Superseded facts.** A spacing or a yield that another eligible fact of the same kind supersedes
  through `supersedesFactIds` is left out.
- **Default spacing.** While the gardener has chosen no spacing, an estimate uses the crop's
  `default_spacing` fact whose method (sown or planted) matches the row's Sow or Plant, from the
  nearest level that has one: variety, then crop, then broader crop. It is worked out when read,
  never stored in the draft as the gardener's choice, and always marked as the catalog's default.
  With no default for the method, the gardener chooses, as for a sown tomato in release
  2026.12.22-internal-r12, which has a default for planting only. Every other spacing and the
  gardener's own stay available and take its place.
- **Spacings.** Steps of `establishment_guidance` with both a `within-row` and a `between-row`
  distance, from the variety, the crop and the broader crop. All are listed with their action,
  material, layout, setting, conditions and what they apply to. They are not filtered or ranked
  by setting, so a greenhouse spacing is listed with its setting shown. The
  gardener can type their own. Distances in metres, inches or feet become centimetres. Steps
  with only one distance, such as `final-spacing`, are left out: Hortinis does not assume a
  layout.
- **Yields.** `yield` facts in `kg/m2` on `planted-area`. Hortinis uses the nearest level that has
  a usable one: variety, then crop, then broader crop. A yield is never used for the crop above
  its subject. Release 2026.12.22-internal-r12 has at most one usable yield per subject. If a later
  release has several at that level, none is used and the screens say so: Hortinis does not pick
  one, merge them or go on to a broader crop. Each keeps its harvested part, place, mass basis and
  time basis; one per `production-year` is used as given, with that basis shown. Where the mass
  basis is `not-stated`, the explanation says that the source does not state how the yield was
  weighed.
- **Yields left out.** A yield from a growth chamber, hydroponics or soilless growing is not used,
  because a garden bed cannot be compared with it, and the screens say why when that leaves no
  figure. The catalog names such a system only in the context note "Growing system: …", so a text
  rule reads that English note. In release 2026.12.22-internal-r12 it leaves out one fact, Golden
  garden purslane, grown in hydroponic pots; its estimates use the yield of Garden purslane, its
  broader crop. The other six facts it left out in r11 have been replaced by outdoor yields.
  Tunnels and greenhouses with soil or substrate stay. A structured catalog field should replace
  this rule.
- **Context notes.** Yields show the notes of their cultivation context
  (`observation.qualifications`), unlike most guidance, because the growing system is there.
- **Missing values.** An estimate without what it needs has no number and gives its reason: no
  spacing chosen and no default, no yield, a yield not used, several yields, a crop the gardener
  named, no catalog or a space not on the plan. Hortinis fills it with no value of its own.
- **Never inferred.** Estimates choose no spacing but the catalog's default and do not judge whether
  a space is large enough. Only automatic planning, when the gardener asks for it, chooses a space,
  a method, dates and an amount.
- **Saved copy.** The draft keeps the gardener's choices as catalog IDs and reads the active
  snapshot; a choice that snapshot does not have counts as not chosen, so the default applies. A crop project planned by
  area or harvest saves a copy of the spacing, chosen or default, and the yield used, or the reason there was no yield,
  every text in both languages or as recorded, and the release. Changing its crop, variety or
  method drops the copy, and entering a number of seeds or plants replaces the goal.

### Automatic planning

From Garden walk milestone 8 on, one button fills in what is empty in a season draft: the space, Sow
or Plant, the dates and the amount. The gardener reviews the draft as before, and nothing becomes a
crop project until they confirm.

- **What Hortinis evaluates.** The catalog's sun need, plant family, rotation step, default spacing
  and yield, windows counted from the last spring frost and calendar windows, times to harvest,
  picking periods, and the time in the ground, last stage and wait of green manures. From the
  garden: its last spring frost ([ADR-0027](0027-last-spring-frost-lookup.md)), the sun, size and
  crops of its spaces, and the plantings recorded in Hortinis.
- **Hortinis's own rules.** How these values combine is Hortinis's choice, not the catalog's, and the
  screens label it so: the days both windows share, when a space is free again, the order of
  preference between spaces, the years between two crops of a family, the rotation order, the equal
  share of free area and the weeks between repeats.
- **Whose value it is.** A run changes only empty values and those Hortinis filled in itself. A filled
  value the gardener edits becomes theirs. When they change the crop or variety, filled values stay
  filled in, for another crop: their reasons do not hold until the next run, or until the same crop
  and variety are back. Undo reverses the last run value by value and keeps what
  was edited since. The draft names its last run, so Undo is refused once a newer run or Remove
  filled-in values was applied, for example in another tab. Remove filled-in values takes away the
  values of every run, and can be undone the same way. A repeat the gardener turned on stays on with its starting numbers, unless its
  dates go too.
- **Why, for every value.** A filled value names its catalog facts and rules by ID, with the frost date
  used, what was free in the space and the earlier crop that counted. The screens read the source,
  scope, review status and release live from the active snapshot. The draft holds no catalog text
  but the names of an earlier crop, as plantings do. A value left empty gives its reason.
- **Eligible records.** Active facts and rules whose content review is not rejected or superseded and
  that no other eligible one supersedes (`supersedesFactIds`, `supersedesRuleIds`).
- **Nearest level.** Each value comes from the nearest level that has it: variety, then crop, then
  broader crop. Frost-relative and calendar windows are looked up separately. Of several times at one
  level the longest counts. Of several sun needs, families or steps, the first by ID counts; release
  2026.12.22-internal-r13 has none.

**Sow or Plant.** The usual method is that of the catalog's default spacing. With both methods at the
nearest level, as for bulb onion, Hortinis does not choose, and the dates and space wait for the
gardener. A repeat starts with 2 sowings 2 weeks apart, which a run may replace until the gardener
edits them.

**Dates.**

- Sow uses `direct_sow` windows, Plant `transplant` and `plant`, indoor sowing `start_indoors` and
  `sow_indoors_or_undercover`. `establish_outdoors` does not say which method it means: it counts for
  each usual method, so for both with bulb onion, and for none without a default spacing.
- The dates are the days the window counted from `last_spring_frost` and the calendar share, or the
  later of the two when they share none. A frost window of a single day means "from that day on".
  Used alone, it stays open until 84 days after the last frost, the longest any spring frost window runs
  in release 2026.12.22-internal-r13, and gives that day, or today once it has passed.
- The calendar is used alone without a frost date, with "No spring frost here", and for a crop whose
  usual method has no such window: corn salad, garlic, Brussels sprouts and cardoon in release
  2026.12.22-internal-r13. The frost dates are used alone for a method without a calendar. Both are
  said.
- Of several calendar windows, the one that shares days with the frost window is used; without a frost
  date, the next one still open.
- Windows counted from the first autumn frost are not used: the garden has no such date.

**When a space is free again.** After the last sowing or planting day, the longest time to the start of
harvest and the longest picking period.

- Times come from `harvest_guidance`: `time-to-harvest` from `sowing` or `seeding` when sown, from
  `transplanting`, `planting`, `planting-sets` or `planting-tubers` when planted, and
  `harvest-period`. A month counts as 31 days. A time with a condition, from another start or on a
  fact with conditions is not used.
- With no time from planting, the longest time from sowing counts from the planting day, and the app
  says so. `days_to_first_harvest` is not used, although the harvest check uses it: for tomato it
  gives 55 to 90 days from planting out, and planning keeps the 120 days from sowing, to be safe.
- A planting or project without an amount fills its space. A planting past that day but not cleared,
  one with no known end, a lasting crop and a crop the gardener named keep their space until cleared.

**Choosing a space.** A space must have the right sun, be free from the first day of the dates and have
enough room. Unknown sun does not block, and the app says so. A space not on the plan is never chosen,
since its size is not known. Then Hortinis prefers, in this order and never as a condition:

1. no crop of the same family within its years: onion 5; cabbage, nightshade and carrot 4; squash, pea,
   beet, lettuce and grass 3; "Other" none. The repeats of one row do not count against each other;
2. the rotation beans → leaves → roots → fruits → beans;
3. the smallest space that fits, or for a green manure the largest empty area.

The family and the step come from the catalog's `rotation_classification`, matched on `scheme.field`
(`Hortinis rotation group`, `Hortinis rotation step`) and never on `scheme.sourceId`. The years and the
order are a choice: sources disagree, from 2 to 6 years for most families. They were set from
[Terre Vivante](https://www.terrevivante.org/contenu/rotation-des-cultures-quoi-comment-faire/),
[Gerbeaud](https://www.gerbeaud.com/jardin/fiches/modeles-rotation-des-cultures-au-potager,1531.html),
the [South Tyrol farmers' union](https://www.sbb.it/public/fileadmin/user_upload/Innovation/Hauptseite_Innovation/INNOProdukte/221123_Fruchtfolge.pdf)
and the [Île-de-France plant health bulletin](https://driaaf.ile-de-france.agriculture.gouv.fr/IMG/pdf/bsv_maraichage2026-03.pdf)
for the years, and [Jardiner Malin](https://www.jardiner-malin.fr/fiche/rotation-cultures-definition-methode.html)
for the order.

When no space fits, the gardener can choose any space from a list that gives every problem of each. It
is then their own choice, which no run moves. The problem stays as a quiet note and blocks nothing. A
crop whose known area is too big beside the others in its space takes no room from them, whether it is a
draft row, a crop project or a planting, and still counts in the rotation. Plantings count first, then
the largest areas that fit.

**Amounts.** A space's free area is shared equally between its crops without an amount, as an area the
gardener can edit. A later run may shrink a filled area to make room, and shows the change. With no
free area left, the amount stays empty.

**Repeats.** Only when the gardener turns them on. The weeks between sowings are the longest picking
period. Filled dates are split between the sowings; typed dates stay. A green manure is sown once: a run
takes its repeat away.

**Green manures.** Only those the gardener chose, placed last, by area, where a space is empty.

- The catalog has no field for them. Hortinis recognises one by a `care_guidance` action `terminate`
  with an `after` timing from `sowing`, its time in the ground. Older `terminate` actions without that
  timing are ignored. The `before` timing is the last stage, a `calendar-months` timing the months it
  is cut in, and the action `plant` with an `after` timing from `incorporation` the wait before the
  next crop.
- The sowing dates must leave room for the longest time in the ground and the longest wait before the
  next crop there. The last day to dig it in is the longest time in the ground, but no later than the
  end of the last month it is cut in.
- It is there to cover the soil, so between equal spaces it takes the largest empty area, while other
  crops take the smallest space and leave the large ones free.
- Crimson clover has two sowing seasons. The context's `plantingSeason` pairs each window with its time
  in the ground.

**Own seedlings.** "I grow my own seedlings" is off by default and offered on a planted crop with indoor
sowing dates, which follow the same frost and calendar rule. Creating the projects then adds one task,
due on the first indoor day with its last day kept. An indoor window of a single day closes when
planting out starts. Undo removes the task unless it is done.

**Not planned.** Hortinis chooses no crop and no variety, and does not decide which crops to repeat. It
does not plan a crop the gardener named or a lasting crop, meaning one without a rotation group. The
catalog marks only some perennials as such, so the missing group stands for all of them; it also covers
its ornamental plants, annual ones included.

### Growing guide

From Garden walk milestone 6 on, a read-only guide shows what the catalog says about growing a
crop and variety. It works offline, stores nothing and creates no task, reminder or other record.

- **Facts shown.** Active facts whose content review is not rejected or superseded, in the
  sections Care (`care_guidance`), Watering (`watering_guidance`), Feeding
  (`nutrition_guidance`), Harvest and storage (`harvest_guidance`), Spacing (`default_spacing`),
  Site (`site_guidance`) and Variety traits (`variety_traits`). Hortinis evaluates none of them, even
  when a check evaluates the same fact elsewhere: the guide shows every `harvest_guidance` fact,
  with or without a time to harvest.
- **Description.** The top of the guide shows the variety's own short description
  (`cultivar_description`), or else the crop's (`display_description`), never the broader crop's.
  It names whose it is and shows its source and review status. Without one, nothing
  shows. With a description but no guidance, the guide shows the description and the closing line
  names every section as empty.
- **Feeding.** Amounts are shown in each unit the source gives and never converted or evaluated.
  Rates the catalog marks as unresolved (`unresolvedSourceRates`) are left out; the rest of the
  fact still shows. What an excess comes from is labelled "Avoid", never "Product".
- **Spacing.** The catalog's default spacing for each method, Sown or Planted, with its distance in
  the row and between rows. The other spacings (`establishment_guidance`) are not shown.
- **Site.** Each option keeps its role, its codes and its text, including the soil pH recorded in
  the option. "Avoid" stands out as "Do not" does. The separate `soil_ph_range` fact,
  pollination, eating quality and photos are not shown.
- **Variety traits.** Label and value rows on a cultivar or a growing type, with the plant part,
  the rating's scale and the compared variety. A score that only repeats its label shows once.
- **Ways in.** A planting's menu on the walk, the crop fields of Add planting, Change planting and
  Plan a crop once a catalog crop is chosen, and a crop project. Log work has none. In a form, the
  guide is about the catalog crop and variety chosen, not a variety the gardener named.
- **Subject chain.** As for evidence items: variety, crop and broader crop, kept in separate
  groups that each name their subject. Only sections with guidance appear, and one closing line
  names the empty ones. It leaves out a section when any of these subjects has a related fact that
  the guide does not show: `rotation_classification` for Care, `establishment_guidance` or
  `spacing` for Spacing, and `sun_requirement`, `soil_ph_range`, `soil_texture` or
  `drainage_requirement` for Site. A crop the gardener named, a crop missing from the active snapshot, no
  guidance and no catalog each say so. The closing line names Variety traits only for a catalog
  variety. A variety the gardener named, one missing from the snapshot or one with neither
  guidance nor a description leaves the crop's guidance, with a line that says so. When only the
  variety is in the snapshot, its guidance stays with a line saying that the crop is missing.
- **As recorded.** Written text is shown in full with its setting, growing context, conditions,
  stage, applicability and qualifications. Items are never filtered, merged or hidden, even when
  two are identical or a detail repeats the text. The notes on a fact's cultivation context
  (`observation.qualifications`) are left out: they are curation notes, such as
  "Life stage: ripe fruit". Only the frost and germination evidence, the
  cultivation windows and the yields of season estimates still show them.
- **Codes.** Hortinis gives the catalog's codes short English and French labels: nouns for
  actions, never a composed sentence. The labels cover every code of the pinned schema bundle; a
  code without a label is shown as recorded. "Do not" stands above the written text with an icon,
  an outline and bold text.
- **Celsius.** The guide never shows °F. Structured values and °F inside written text become
  whole °C, the one change Hortinis makes to written text. A difference, such as "2–3 °F of
  warming", is scaled only, and where the source gives °C too its own value is kept. Inches and
  feet stay as written.
- **French-only ratings.** SEMAE ratings the catalog has only in French carry an FR tag in the
  English guide until the catalog translates them.
- **Source and release.** Each item shows its source link and review status. The release is
  shown once, at the top of the guide.
- **Descriptions in the crop picker.** The short description under a crop or variety in the
  picker has no source line, review status or release: an option holds no link. The guide shows
  the description with its source.
- **Back.** The guide closes on the phone's Back through the browser's `CloseWatcher`, so what is
  under it stays open. Browsers without it (Safari) leave the page, as they do for any dialog.

## Alternatives considered

Evaluating the catalog's cultivation rules would need rule types and site data the catalog does
not hold for watering, and would add advice the owner has not reviewed. Filtering guidance by
setting or site would hide evidence the gardener can judge better than Hortinis can. Working out
episodes from history on every read would avoid storing them, but a dismissal and its restore
must apply from the moment they happen, which a stored episode expresses directly. Keeping only
catalog IDs with a response would leave tasks unexplained after a catalog replacement.

## Consequences

- A cleared release can replace the internal preview without changing the contract: every item
  names its release, source and review status, and saved copies keep the text they showed.
- Emergence and harvest checks reuse the same evidence scopes, saved copies and deduplication
  key, and add the evaluated germination and harvest durations.
- Evidence copies grow with the guidance they hold; they are small next to the catalog itself.

## Verification

Table-driven tests cover the evidence projection (`catalog-evidence.rule.spec.ts`) and episode
rules (`suggestions.rule.spec.ts`). Persistence and service specs run against fake IndexedDB
with a fixed clock and the synthetic catalog fixture's `gardenChecks` records, including two
database connections accepting the same suggestion and a snapshot replacement and rollback after
a response. The rule specs in `features/season/` cover the estimates, every missing reason and the
yield wordings of releases r11 and r12; `season-service.spec.ts` covers the saved copy, creating once from
two connections and Undo. `planning-evidence.rule.spec.ts` covers every catalog shape automatic planning
reads, and `season-draft-persistence.spec.ts` the runs, their Undo and the seedlings task.
