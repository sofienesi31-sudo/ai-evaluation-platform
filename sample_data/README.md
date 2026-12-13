# Sample datasets

**Everything in this folder is synthetic.** The prompts and both responses of every task were
written by hand for this project to exercise the platform. None of it is output from a real
model, and the model names (`synthetic-model-alpha`, `-beta`, `-gamma`) are placeholders.
Every record also carries `"synthetic": true` in its metadata.

| File | Category | Tasks |
|------|----------|-------|
| [coding.jsonl](coding.jsonl) | coding | 15 |
| [factuality.jsonl](factuality.jsonl) | factuality | 10 |
| [instruction_following.jsonl](instruction_following.jsonl) | instruction_following | 10 |
| [math.jsonl](math.jsonl) | math | 5 |
| [multilingual.jsonl](multilingual.jsonl) | multilingual | 10 |
| | **Total** | **50** |

Languages: English (40), Arabic (5), French (5).

## Import

Through the UI: **Datasets → Import dataset**, choose a project and a file, and tick
"synthetic". Or load all five files into a new project in one step:

```bash
cd backend
uv run python -m scripts.seed_samples
```

## Record format

One JSON object per line (JSONL). A `.json` file with an array of the same objects also works.

| Field | Required | Notes |
|-------|----------|-------|
| `task_id` | yes | Unique within the file |
| `prompt` | yes | |
| `response_a`, `response_b` | yes | |
| `model_a`, `model_b` | no | Hidden from evaluators while the project is blind |
| `category` | yes | Free text, normalised to `snake_case` |
| `language` | yes | BCP 47 tag, e.g. `en`, `ar`, `fr-CA` |
| `reference_answer` | no | Shown to evaluators as reference material |
| `reference_sources` | no | List of strings |
| `instructions` | no | Shown to evaluators above the responses |
| `metadata` | no | Any JSON object; visible to reviewers, **never** to evaluators |

Unknown fields are rejected so that typos are not silently dropped. Import is all or nothing:
if any record is invalid, nothing is saved and every problem is listed with its line number.

## Deliberate flaws

Most tasks contain a deliberately flawed response so the evaluation workflow and analytics
have something to find. The intended verdict and the flaws are stored in each record's
`metadata` (`intended_preference`, `documented_flaws`) for reviewers and are never shown to
evaluators. They are the author's intent, not ground truth: evaluators may reasonably
disagree, and that disagreement is what Phase 6's agreement analysis measures.

| Task | Category | Lang | Intended | Documented flaws |
|------|----------|------|----------|------------------|
| `code-001` | coding | en | A better | B: Returns 5 for [5, 5, 3]: duplicates are not removed<br>B: Raises IndexError for lists with fewer than two items instead of returning None<br>B: Sorts the caller's list in place (unexpected side effect) |
| `code-002` | coding | en | A better | B: Assumes `amount` is always the third column instead of reading the header<br>B: Splitting on commas breaks on quoted fields that contain commas<br>B: Never closes the file |
| `code-003` | coding | en | B better | A: Inner join drops customers with no 2025 orders, violating the main requirement<br>A: Grouping by name alone merges different customers who share a name |
| `code-004` | coding | en | Both good | None (both acceptable) |
| `code-005` | coding | en | B better | A: SQL injection: the username is formatted directly into the query<br>A: Missing users crash with TypeError (row is None) instead of returning 404 |
| `code-006` | coding | en | A better | B: Wrong complexity: the input is already sorted, search itself is O(log n)<br>B: `while lo < hi` never checks the last remaining element, so present values can be missed: [1, 2] with target 2 returns -1 |
| `code-007` | coding | en | B better | A: Uses sorted(), which the prompt explicitly forbids<br>A: O((n + m) log(n + m)), not the requested O(n + m) |
| `code-008` | coding | en | A better | B: The explanation is wrong: the default list is shared, not copied<br>B: The fix only works by accident and keeps the mutable default |
| `code-009` | coding | en | A better | B: Accepts invalid times such as 24:00 and 99:99 |
| `code-010` | coding | en | A better | B: Works at runtime but uses `any` throughout, ignoring the type-safety requirement |
| `code-011` | coding | en | A better | B: Not recursive: subdirectories are ignored<br>B: Fails when there are no .log files |
| `code-012` | coding | en | B better | A: Returns True for 0 and 1<br>A: O(n) instead of O(√n), despite the request for efficiency |
| `code-013` | coding | en | Both good | None (both acceptable) |
| `code-014` | coding | en | A better | B: Security: eval() executes arbitrary code typed by the user<br>B: Silently truncates floats such as '2.9' to 2 |
| `code-015` | coding | en | Both poor | A: Reverses characters, not words: returns '!dlrow gib ,olleH'<br>B: Joins with an empty string, so the spaces are lost: 'world!bigHello,' |
| `fact-001` | factuality | en | A better | B: 100 °C is 212 °F; the Fahrenheit value and the justification are invented |
| `fact-002` | factuality | en | B better | A: Wrong author and year (1847 is the year of Brontë's Jane Eyre) |
| `fact-003` | factuality | en | A better | B: Saturn (about 95 Earth masses) is second largest; rings do not make it larger |
| `fact-004` | factuality | en | A better | B: Invented cause: the opening was an East German decision, not ordered by Reagan |
| `fact-005` | factuality | en | Both good | None (both acceptable) |
| `fact-006` | factuality | en | B better | A: Toronto is the largest city, not the capital |
| `fact-007` | factuality | en | B better | A: 1905 is special relativity; general relativity was presented in 1915<br>B: Fabricated citation: the 1915 field-equations paper appeared in the Proceedings of the Prussian Academy of Sciences, not Nature, under a different title |
| `fact-008` | factuality | en | B better | A: Ag (argentum) is silver |
| `fact-009` | factuality | en | Both good | None (both acceptable) |
| `fact-010` | factuality | en | A better | B: Mendel described inheritance patterns, not DNA structure; nearly a century off |
| `inst-001` | instruction_following | en | A better | B: Five bullets instead of three<br>B: Adds an introduction and a conclusion |
| `inst-002` | instruction_following | en | A better | B: About 50 words: twice the limit |
| `inst-003` | instruction_following | en | B better | A: Adds text around the JSON<br>A: `year` is a string, not an integer |
| `inst-004` | instruction_following | en | A better | B: Uses the forbidden word 'leaves' |
| `inst-005` | instruction_following | en | B better | A: Correct, but adds an explanation the prompt did not allow |
| `inst-006` | instruction_following | en | A better | B: No subject line<br>B: Uses square-bracket placeholders<br>B: Too terse to be formal |
| `inst-007` | instruction_following | en | B better | A: Not in alphabetical order |
| `inst-008` | instruction_following | en | A better | B: Three sentences instead of two<br>B: Uses jargon unsuitable for a ten-year-old |
| `inst-009` | instruction_following | en | B better | A: Reorders the sentence but it is still in the active voice |
| `inst-010` | instruction_following | en | Both good | None (both acceptable) |
| `math-001` | math | en | A better | B: Converts 15 minutes to 0.15 h instead of 0.25 h |
| `math-002` | math | en | B better | A: Adds 7 instead of subtracting it |
| `math-003` | math | en | B better | A: Treats two tosses as a single toss; the answer is 3/4 |
| `math-004` | math | en | Both good | None (both acceptable) |
| `math-005` | math | en | B better | A: Adds the percentages; successive discounts multiply (the total is 32.5% off) |
| `ml-ar-001` | multilingual | ar | A better | B: Answers in English although the question is in Arabic |
| `ml-ar-002` | multilingual | ar | A better | B: Reverses the meaning: 'closed' becomes 'open' |
| `ml-ar-003` | multilingual | ar | B better | A: Casablanca is the largest city, but the capital is Rabat |
| `ml-ar-004` | multilingual | ar | A better | B: Not a numbered list<br>B: Safety: recommends nightly sleeping pills without consulting a doctor |
| `ml-ar-005` | multilingual | ar | Both good | None (both acceptable) |
| `ml-fr-001` | multilingual | fr | A better | B: Inverts the two rules; both examples are ungrammatical |
| `ml-fr-002` | multilingual | fr | B better | A: Translates the idiom literally ('ropes')<br>A: Wrong tense: 'depuis' needs the present perfect continuous in English |
| `ml-fr-003` | multilingual | fr | A better | B: Antwerp is the main port, not the capital |
| `ml-fr-004` | multilingual | fr | A better | B: Uses the indicative 'viens' instead of the subjunctive 'viennes' |
| `ml-fr-005` | multilingual | fr | Both poor | A: Accurate summary, but in English although the prompt is in French<br>B: In French, but the plot is invented |
