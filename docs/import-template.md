# Question import template

Use plain text in this structure. TXT files work directly. DOC, DOCX, and PDF require Apache Tika through `TIKA_URL` or a local `tika` CLI.

## Supported pattern

```text
Question 1: What is 2 + 2?
A) 3
B) 4
C) 5
D) 6
Answer: B

Question 2: Which language runs in the browser?
A) Python
B) Rust
C) JavaScript
D) Go
Correct: C
```

## Parsing rules

- A question block is separated by a blank line.
- The first non-empty line becomes the question text.
- Answer choices must use `A`, `B`, `C`, and `D`.
- Choice markers accepted: `A)`, `A.`, `A:`, `A-`
- The answer line must use `Answer:` or `Correct:` followed by `A`, `B`, `C`, or `D`.
- Extra lines after the first question line are appended to the question text until choices begin.

## Notes

- Keep one correct answer per question.
- Keep four answer choices for each question.
- If parsing fails, convert the document to text and compare it to this template.
