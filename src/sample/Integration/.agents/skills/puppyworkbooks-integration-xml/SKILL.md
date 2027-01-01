---
name: puppyworkbooks-integration-xml
description: Create, modify, and validate PuppyWorkbooks integration pipelines and their separate Power Fx worksheet XML files, including mock and scenario testing.
---

# PuppyWorkbooks integration and worksheet XML

Use this skill when generating an integration, its worksheets, or a standalone worksheet. The annotated worksheet schema is bundled at `references/WorkSheet.xsd`; obtain `Integration.xsd` from the supplied schemas. Consult them for every step's supported attributes, child elements, order, and types; schema-valid XML is necessary but does not guarantee runnable formulas, credentials, or providers. Do not assume access to application source or samples.

## Workflow and layout

1. Establish the incoming record fields and types, transformations, routing, grouping, destinations, and desired test cases. Ask for missing connection details rather than inventing credentials.
2. Prefer **separate worksheet files** in a `worksheets/` folder next to the integration. Use `<Worksheet FilePath="worksheets/name.xml" />` in each `Map`, `Filter`, `Reduce`, or `Switch`. The referenced file has a `<WorkSheet>` root. Paths are relative to the owning integration, including references inside switch branches; referenced mock files and child integrations are also relative to their owning integration. Inline `<Worksheet>` is supported when explicitly requested or appropriate for a tiny definition.
3. Generate complete, consistent files, including every referenced worksheet and any referenced mock files. Use realistic non-secret mock data and unique, stable step IDs. Copy the actual supplied schemas into `schemas/` beside the integration and add `xsi:noNamespaceSchemaLocation` to each XML root, using a path relative to that XML file (for example, `schemas/Integration.xsd` and `../schemas/WorkSheet.xsd`). Declare `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"`; the schemas have no target namespace. These hints let schema-aware editors load the correct XSD while authoring. Validate the integration and each separate worksheet with an XSD-aware validator, then run safe mock and worksheet scenario checks using the CLI below and inspect results.

Suggested deliverable layout:

```text
integration.xml
schemas/
  Integration.xsd
  WorkSheet.xsd
worksheets/
  normalize.xml
  active.xml
mocks/
  priority.csv
```

## A complete mockable example

`integration.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<Integration xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
             xsi:noNamespaceSchemaLocation="schemas/Integration.xsd"
             Name="Orders">
  <Steps>
    <CsvInput Id="orders" FilePath="orders.csv">
      <MockDataSources>
        <MockData Name="Standard">Name,Amount
Alice,10
Bob,20</MockData>
        <MockData Name="Priority" FilePath="mocks/priority.csv" />
      </MockDataSources>
    </CsvInput>
    <Map Id="normalize"><Worksheet FilePath="worksheets/normalize.xml" /></Map>
    <Sort Id="sort" Field="Name" />
    <CsvOutput Id="output" FilePath="result.csv" />
  </Steps>
</Integration>
```

`worksheets/normalize.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<WorkSheet xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
           xsi:noNamespaceSchemaLocation="../schemas/WorkSheet.xsd">
  <Name>Normalize</Name>
  <Variables>
    <Variable><Key>InputRecord</Key><Value>{Name: "Example", Amount: "5"}</Value></Variable>
  </Variables>
  <Cells>
    <WorkCell><Id>1</Id><Name>Name</Name><Formula>InputRecord.Name</Formula></WorkCell>
    <WorkCell><Id>2</Id><Name>DoubleAmount</Name><Formula>Value(InputRecord.Amount) * 2</Formula></WorkCell>
  </Cells>
</WorkSheet>
```

`mocks/priority.csv` contains populated mock records:

```csv
Name,Amount
Cara,30
Drew,40
```

The sample `InputRecord` variable enables standalone evaluation; the integration supplies the actual record at runtime. In particular, keep any input fields needed later by explicitly projecting them in the map worksheet. Resolve schema-location paths from the XML file's own directory; if a standalone worksheet is stored outside `worksheets/`, adjust its path accordingly.

## Integration structure and steps

The root sequence is optional `Comments`, `HttpConfigurations`, `SecretManager`, then `Steps`. Place steps in execution order. Consult the bundled schema before generating configuration not shown here.

| Element | Purpose and authoring notes |
| --- | --- |
| `CsvInput` | Read CSV; `FilePath` points to a file, and the first row is headers. Values are strings; use `Value` for numeric formulas. |
| `JsonInput` | Read JSON with `FilePath` and optional `JsonPath` such as `$.items[*]`. |
| `XmlInput` | Read XML with `FilePath` and `XmlItemElement` for repeating records. |
| `FileSystemInput` | Enumerate files using `FilePath`, optionally `AddFileSizeField`, `AddCreatedOnDate`, and `AddLastModifiedDateField`. |
| `ServiceBusInput` | Consume JSON-object messages; specify `ConnectionString`, `TopicName`, and `SubscriptionName`. Requires a configured Azure Service Bus resource. |
| `SqlProvider` | Query or write SQL via `ConnectionString` and a `<Query>` child, or `TableName` for an insert. `<SqlParam Name="@Id" FromField="Id" />` binds an incoming field; `FromValue` is the alternative. The host needs a vendor-specific connection factory. |
| `HttpProvider` | Read or send using `HttpConfiguration`, `Endpoint`, `HttpMethod`, optional `JsonPath` and `PayloadFormat` (`Json`, `Xml`, `Csv`). Configure named clients and credentials in `HttpConfigurations` as needed. |
| `MemoryProvider` | Programmatic input/output; a child integration can receive its parent record through its first memory provider. Do not assume it contains data when run on its own. |
| `Map` | Evaluate a worksheet for each record. Its named non-empty formula cells form the **replacement** record; project all fields required downstream. |
| `Filter` | Keep or discard according to the final evaluated cell; `KeepWhenTrue="false"` reverses the default. |
| `Reduce` | Maintain state per group; use `InitialStateJson` or `InitialState`, optional `GroupByField`, and `OutputField`. The cell matching `OutputField` supplies the next state; otherwise the set of cell results supplies it. Do not assume the last cell is used. See reduction caveat below. |
| `Sort` | Buffer and stably sort on required `Field`; `Descending="true"` reverses ascending order. Numeric values compare numerically and text case-insensitively. |
| `Switch` | Evaluate named Boolean worksheet cells. Each true branch executes in declaration order on the rows produced by earlier matching branches; no match passes the original row through. Branch names must identify worksheet cells. |
| `RunIntegration` | Run `FilePath` child once per row; optional `FromField` supplies just that value. Child data is injected into the first `MemoryProvider`; the parent continues with its original row, not the child's results. |
| `CsvOutput`, `JsonOutput`, `XmlOutput` | Write rows to `FilePath`. XML also accepts `XmlRootElement` and `XmlRecordElement`. |

A first file or Service Bus input establishes rows; otherwise processing starts from an empty row. A later input runs per incoming row and merges returned fields, with the input winning collisions. External providers also run per row; returned fields merge into it. Output status may appear in `<id>.Status`, `<id>.StatusMessage`, and `<id>.AffectedRows`; file outputs also supply `<id>.FilePath` and `<id>.LineNumber`.

**Switch caution:** the XSD permits file outputs in branches, but the default runner does not execute them there. Use maps, filters, reducers, nested switches, or unified providers in branches; keep file outputs outside. For a `Reduce`, the default runner's top-level reducer maintains state while forwarding original records, and defers downstream file outputs; do not assume those outputs contain a final aggregate. Verify the actual results with mock debug output, especially with grouped, nested, or multiple reducers.

For example, references remain separate for routing and reducing:

```xml
<Switch Id="route">
  <Worksheet FilePath="worksheets/route.xml" />
  <Branch WorkCell="IsPreferred">
    <Map Id="preferred"><Worksheet FilePath="worksheets/preferred.xml" /></Map>
  </Branch>
</Switch>
<Reduce Id="sum" OutputField="Total" GroupByField="Category">
  <InitialStateJson>0</InitialStateJson>
  <Worksheet FilePath="worksheets/sum.xml" />
</Reduce>
```

The routing worksheet needs an `IsPreferred` Boolean cell. The sum worksheet needs a `Total` cell such as `State + Value(InputRecord.Amount)`. Ensure previous maps preserve `Amount` and `Category`.

## Worksheet rules

The standalone sequence is `Name`, optional `Variables`, `Cells`, then optional `TestScenarios`. Prefer child elements, not the attribute forms permitted by the XSD: the standalone serializer maps `Key`, `Value`, `Id`, `Name`, `Formula`, and `Comments` from children. Variables contain Power Fx expressions, evaluated before cells; cells run in order, and later cells can refer to earlier cell names. Use unique Power Fx-compatible names.

Formulas have no Excel-style leading `=`. In XML escape `&` as `&amp;`, `<` as `&lt;`, and, as appropriate, `>` and quotation marks as `&gt;` and `&quot;`. Integration worksheets use `InputRecord.FieldName`; reducers additionally use `State`. Common Power Fx functions include `If`, `Coalesce`, `Value`, `Text`, `Upper`, `Lower`, and `Round`; verify availability and types through execution. `AddTax` adds 7%; `AsyncSample` and file-reading `FileLines` are also custom functions. Avoid real file/network dependencies in mock tests.

### Worksheet mock scenarios

`TestScenarios` are worksheet-level mocks, independent of integration mock sources. Append this after `Cells` in `worksheets/normalize.xml` from the complete example above:

```xml
<TestScenarios>
  <TestScenario Name="SingleOrder">
    <Inputs><Variable><Key>InputRecord</Key><Value>{Name: "Ada", Amount: "7"}</Value></Variable></Inputs>
    <ExpectedCells><Cell><Name>Name</Name><Value>Ada</Value></Cell></ExpectedCells>
  </TestScenario>
</TestScenarios>
```

Each scenario runs a fresh worksheet with input expressions overriding or adding variables. Expected values are exact displayed strings, not typed comparisons; inspect formatting in the target environment. A missing expected cell fails. Standalone test mode does not apply the normal input-data override.

## Mocking, safety, and CLI

Input steps and unified providers accept mock data, typically inline CSV for non-HTTP inputs and JSON for HTTP. Use `<MockDataSources><MockData Name="...">...</MockData></MockDataSources>` as in the example, or `FilePath` to refer to a mock file. A scenario name selects its matching mock source; if absent, the first source is used. Missing mock input data can fail. Selecting specific IDs mocks only those IDs: **all other steps may still access real systems or write files**. `ALL` selects all steps and suppresses real output writes, but it is not a security sandbox: loading secrets, reading referenced files, formula functions, and child integration setup can still have side effects. Use harmless values and do not run untrusted XML.

Assuming `PuppyWorkbooks.CLI.exe` is on `PATH`:

```powershell
# Run integration with all eligible steps mocked; inspect step/cell diagnostics.
PuppyWorkbooks.CLI.exe integration.xml --use-mock-data-for-steps ALL --scenario Standard --debug
# Mock only these IDs; other IDs are live.
PuppyWorkbooks.CLI.exe integration.xml --use-mock-data-for-steps orders,output --debug
# Generate an HTML audit report without running the integration.
PuppyWorkbooks.CLI.exe integration.xml --html-report audit.html
# Execute a worksheet normally, or execute all/one worksheet test scenarios.
PuppyWorkbooks.CLI.exe worksheets/normalize.xml
PuppyWorkbooks.CLI.exe worksheets/normalize.xml --test-mode=true
PuppyWorkbooks.CLI.exe worksheets/normalize.xml --test-mode=true --scenario SingleOrder
```

The scenario commands require the `TestScenarios` block above. For normal worksheet execution, `--input-data-path inputs.json` reads an object keyed by existing variable/cell names, with values interpreted as Power Fx expressions; for example `{"Multiplier":"3"}`. For a Power Fx string literal use JSON such as `{"Customer":"\"Ada\""}`. Check printed results and errors, not just the process exit code. Test empty input, invalid/blank values, every route and output, and a named and unmatched mock scenario when relevant.

Never place real passwords, tokens, or connection strings in generated fixtures. Use `SecretManager` definitions and `{{ secrets.Name }}` placeholders where supported; see the bundled schema for provider-specific options. A schema-valid configuration may still require host configuration or a real service when not mocked.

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