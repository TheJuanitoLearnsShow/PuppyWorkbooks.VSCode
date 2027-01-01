---
name: puppyworkbooks-workbook-mapping
description: Create and validate standalone PuppyWorkbooks worksheet XML and separate Power Fx worksheets for integration steps, with test scenarios.
---

# PuppyWorkbooks worksheet XML

Use this skill for a standalone worksheet or for a worksheet referenced by a PuppyWorkbooks integration. The annotated `references/WorkSheet.xsd` defines its XML contract. Use an XSD-aware validator as well as the CLI: schema validity alone does not check Power Fx expressions or runtime inputs.

## File layout and linking

Prefer one `<WorkSheet>` XML file per worksheet in a `worksheets/` folder beside the integration. Reference it from each integration step, for example:

```xml
<Map Id="normalize"><Worksheet FilePath="worksheets/normalize.xml" /></Map>
```

The path is relative to the owning integration, including references in switch branches. Create all referenced files. An inline `<Worksheet>` is supported when requested or useful for a very small example, but separate files are easier to reuse and test. For a full integration, use the `puppyworkbooks-integration-xml` skill and its integration schema if available.

When generating XML, make the schema available beside the files (for example, copy the supplied XSD to `schemas/WorkSheet.xsd`) and put `xsi:noNamespaceSchemaLocation` on the `<WorkSheet>` root. The location is relative to that XML file, so a worksheet in `worksheets/` should use `../schemas/WorkSheet.xsd`; a standalone file elsewhere needs the matching relative path. Declare `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"`. This gives schema-aware editors a resolvable validation hint; it does not embed the schema.

## Worksheet structure

A standalone worksheet uses `<WorkSheet>` (capital `S`). Use child elements in the following sequence; attribute forms of variable and cell properties are permitted by the schema but are not read by the standalone serializer.

```xml
<?xml version="1.0" encoding="utf-8"?>
<WorkSheet xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
           xsi:noNamespaceSchemaLocation="../schemas/WorkSheet.xsd">
  <Name>Calculate</Name>
  <Variables>
    <Variable><Key>Multiplier</Key><Value>2</Value></Variable>
  </Variables>
  <Cells>
    <WorkCell>
      <Id>1</Id>
      <Name>Total</Name>
      <Formula>5 * Multiplier</Formula>
      <Comments>Applies the multiplier.</Comments>
    </WorkCell>
    <WorkCell>
      <Id>2</Id>
      <Name>WithTax</Name>
      <Formula>AddTax(Total)</Formula>
    </WorkCell>
  </Cells>
  <TestScenarios>
    <TestScenario Name="Triple">
      <Inputs><Variable><Key>Multiplier</Key><Value>3</Value></Variable></Inputs>
      <ExpectedCells><Cell><Name>Total</Name><Value>15</Value></Cell></ExpectedCells>
    </TestScenario>
  </TestScenarios>
</WorkSheet>
```

`Name`, `Variables`, `Cells`, and `TestScenarios` are optional in the schema, but usable calculations need appropriately named cells with nonempty formulas. Each variable `Value` is a Power Fx expression evaluated before cells. Cells are evaluated in declaration order, so later cells may refer to earlier named results. Use stable, unique, Power Fx-compatible cell and variable names and integer cell IDs. Empty formulas are skipped. Cell `Comments` are optional.

For integration worksheets, the runtime supplies the current row as `InputRecord`; `Reduce` also supplies `State`. To test such a worksheet independently, declare sample variables such as:

```xml
<Variables>
  <Variable><Key>InputRecord</Key><Value>{Name: "Ada", Amount: "10"}</Value></Variable>
  <Variable><Key>State</Key><Value>0</Value></Variable>
</Variables>
```

Only declare variables needed by the worksheet. Sample inputs are not real records or credentials. Integration input replaces the sample record during execution.

## Power Fx and XML

- Write expressions without a leading Excel-style `=`. Use `InputRecord.Amount` for an incoming field and `State` for reducer state.
- Escape XML special characters: `&` becomes `&amp;`, `<` becomes `&lt;`, and `>` or quotes may be written as `&gt;` and `&quot;`. Power Fx string literals require double quotes.
- CSV fields are strings; convert numeric strings with `Value(InputRecord.Amount)`. Examples: `InputRecord.FirstName &amp; " " &amp; InputRecord.LastName`, `Value(InputRecord.Amount) &gt; 100`, and `If(InputRecord.Active, "Yes", "No")`.
- Common functions include `If`, `Coalesce`, `IsBlank`, `Value`, `Text`, `Upper`, `Lower`, and `Round`; verify function signatures and types in the target interpreter. PuppyWorkbooks also provides `AddTax` (adds 7%), `AsyncSample`, and `FileLines` (reads a local file). Avoid external file dependencies when testing mocks.
- A `Map` replaces the input record with the worksheet's named formula-cell results: explicitly project any input fields needed later. A `Filter` uses the last evaluated cell as its predicate. A `Switch` refers to named Boolean cells. A `Reduce` uses the cell matching its `OutputField` as state when available; otherwise it uses the set of cell results. Validate reduce behavior in the actual integration rather than assuming it emits a final aggregate.

## Worksheet mocks and validation

`TestScenarios` are worksheet-level mocks. Each named scenario runs a fresh worksheet and supplies Power Fx input expressions that override or add variables. `ExpectedCells` compares each expected value to the exact displayed output string, not to a typed value; formatting can vary by environment. Missing expected cells fail. Include success, blank/error, and boundary scenarios as appropriate. These tests are separate from an integration's mock data sources and do not replace them.

Assuming `PuppyWorkbooks.CLI.exe` is on `PATH`:

```powershell
# Execute the worksheet and print cell results.
PuppyWorkbooks.CLI.exe worksheets/calculate.xml
# Run all worksheet test scenarios, or just the named one.
PuppyWorkbooks.CLI.exe worksheets/calculate.xml --test-mode=true
PuppyWorkbooks.CLI.exe worksheets/calculate.xml --test-mode=true --scenario Triple
# Override normal execution inputs from a JSON file.
PuppyWorkbooks.CLI.exe worksheets/calculate.xml --input-data-path inputs.json
```

The normal-execution JSON file is an object keyed by existing variable or cell names; each value is interpreted as Power Fx expression text. For example, `{"Multiplier":"3"}` sets a numeric expression, while `{"Customer":"\"Ada\""}` supplies a quoted Power Fx text literal. Normal input overrides are not applied in test mode. Inspect printed errors and scenario results rather than relying solely on process exit status.

Validate the worksheet against the supplied XSD and then run its scenarios. For integration testing, define input mock data on integration steps and run with `--use-mock-data-for-steps ALL --debug`; inspect the resulting rows and cells. Mock mode does not sandbox formulas that read files or other side effects. Never put secrets into examples or test inputs.


---

## Power Fx Syntax Rules & Best Practices

PuppyWorkbooks uses Microsoft Power Fx as its formula expression engine.

### Essential Rules
1. **No Leading Equals Sign (`=`)**: Write formulas directly without Excel's leading `=`.
   - Correct: `InputRecord.Price * 1.05`
   - Incorrect: `=InputRecord.Price * 1.05`
2. **XML Entity Escaping**: Because formulas reside in XML elements, special XML characters must be escaped:
   - `&` (string concatenation or logical AND): Use `&amp;` (e.g., `InputRecord.FirstName &amp; &quot; &quot; &amp; InputRecord.LastName`)
   - `"` (quote literal): Use `&quot;` inside attributes or when escaping text
   - `<` (less than): Use `&lt;` (e.g., `Value(InputRecord.Age) &lt; 65`)
   - `>` (greater than): Use `&gt;` (e.g., `Value(InputRecord.Amount) &gt; 100`)
3. **Record Access in Integration Context**:
   - Access fields on the incoming record using `InputRecord.FieldName` (e.g., `InputRecord.Amount`).
   - For backwards compatibility, direct field names (e.g., `Amount`) are also bound if present.
   - For `Reduce` steps, access previous accumulated state using `State` (e.g., `State + InputRecord.Amount`).

---

## Power Fx Syntax & Built-in Functions Reference

### Operators
- **Arithmetic**: `+`, `-`, `*`, `/`, `^` (power)
- **Comparison**: `=` (equal), `<>` (not equal), `<`, `>`, `<=`, `>=`
- **Text**: `&` (concatenation)
- **Logical**: `And` (or `&&`), `Or` (or `||`), `Not` (or `!`)

### Conditional & Logical Functions
- `If(condition, trueValue, falseValue)`: Conditional branching. Supports multiple condition pairs: `If(cond1, val1, cond2, val2, defaultValue)`.
- `Switch(expression, match1, val1, match2, val2, defaultVal)`: Multi-way branching based on value.
- `Coalesce(val1, val2, ...)`: Returns first non-blank, non-null value.
- `IsBlank(value)` / `IsBlankOrError(value)`: Checks if a value is blank.
- `Blank()`: Returns a blank/null value.

### Text & String Functions
- `Concatenate(str1, str2, ...)`: Joins strings (or use `&amp;`).
- `Upper(text)` / `Lower(text)`: Converts string casing.
- `Trim(text)`: Removes leading, trailing, and excessive internal spaces.
- `Left(text, count)` / `Right(text, count)` / `Mid(text, start, count)`: Substring extraction.
- `Len(text)`: String length.
- `Replace(text, start, count, newText)` / `Substitute(text, oldText, newText)`: String replacement.
- `Text(numberOrDate, [format])`: Formats numbers or dates into strings.
- `Value(text)`: Parses numeric string into decimal number (essential when processing CSV string inputs).

### Mathematical & Numerical Functions
- `Round(num, digits)` / `RoundUp(num, digits)` / `RoundDown(num, digits)`
- `Abs(num)`: Absolute value.
- `Sqrt(num)`: Square root.
- `Power(base, exponent)`: Exponential calculation.
- `Mod(number, divisor)`: Modulo/remainder.
- `Min(val1, val2, ...)` / `Max(val1, val2, ...)`: Extremes.
- `Sum(tableOrList, [expression])` / `Average(...)`: Aggregate calculations.

### Date & Time Functions
- `Date(year, month, day)` / `Time(hour, minute, second)` / `DateTime(year, month, day, hour, minute, second)`
- `Now()` / `Today()`: Current date/time.
- `Year(date)` / `Month(date)` / `Day(date)` / `Hour(time)` / `Minute(time)` / `Second(time)`
- `DateAdd(date, delta, TimeUnit)` / `DateDiff(date1, date2, TimeUnit)`: Date arithmetic (e.g., `TimeUnit.Days`, `TimeUnit.Months`).

### Table & Collection Functions
- `[item1, item2, item3]`: Inline array/table literal.
- `{Field1: val1, Field2: val2}`: Inline record literal.
- `Table({Col: 1}, {Col: 2})`: Creates a structured table.
- `First(table)` / `Last(table)`: Retrieves first/last record.
- `CountRows(table)`: Counts rows in table.
- `LookUp(table, condition, [resultExpression])`: Finds first matching record or projected expression.
- `Filter(table, condition)`: Filters rows from table.

---

## Custom PuppyWorkbooks Power Fx Functions

PuppyWorkbooks registers custom reflection functions available in formulas:

1. `AddTax(amount: Decimal) -> Decimal`
   - Adds 7% tax to decimal input: `AddTax(100.00) -> 107.00`.
   - Example: `<Formula>AddTax(Value(InputRecord.Price))</Formula>`
2. `FileLines(filePath: String) -> Table<Price: Decimal>`
   - Reads file lines from `filePath` and exposes them as a table containing a decimal `Price` column.
   - Example: `<Formula>Sum(FileLines(&quot;prices.txt&quot;), Price)</Formula>`
3. `AsyncSample(option: String) -> Record<AsyncNewValue: String>`
   - Sample asynchronous function returning a record with `AsyncNewValue`.

---

## External Power Fx Documentation

For in-depth reference on language features, grammar, and function signatures:
- Microsoft Power Fx Overview: [https://learn.microsoft.com/en-us/power-platform/power-fx/overview](https://learn.microsoft.com/en-us/power-platform/power-fx/overview)
- Microsoft Power Fx Formula Reference: [https://learn.microsoft.com/en-us/power-platform/power-fx/formula-reference](https://learn.microsoft.com/en-us/power-platform/power-fx/formula-reference)

---

## Validating Worksheets with the CLI Tool

The `puppyworkbooks` CLI executable is available in the system's PATH.

### Direct Worksheet Evaluation
Evaluate a standalone worksheet XML file or integration mapping file directly to verify formulas and cell output:

```powershell
puppyworkbooks path/to/worksheet.xml
```