export interface PowerFxParameter {
    name: string;
    optional: boolean;
    variadic: boolean;
    description?: string;
}

export interface PowerFxSignature {
    parameters: PowerFxParameter[];
}

export interface PowerFxFunction {
    name: string;
    signatures: PowerFxSignature[];
}

const PARAMETER_DESCRIPTIONS: Record<string, Record<string, string>> = {
    Average: {
        Table: 'Table to operate on.',
        NumericFormula: 'Formula to evaluate for each record. The result is used for the aggregation.'
    },
    DateAdd: {
        StartDateTime: 'Date/time value to operate on.',
        NumberOfUnits: 'Number, in TimeUnit units, to add to StartDateTime.',
        TimeUnit: 'The type of units to add. If omitted, TimeUnit.Days is used.'
    },
    DateDiff: {
        StartDateTime: 'Date/time value to operate on.',
        EndDateTime: 'Date/time value to compare with StartDateTime.',
        TimeUnit: 'The type of units to return. If omitted, TimeUnit.Days is used.'
    },
    ForAll: {
        Table: 'Table to be acted upon.',
        Formula: 'Formula to evaluate for all records of the Table.'
    },
    If: {
        Condition: 'Formula to test for true.',
        ThenResult: 'Value to return when the corresponding condition evaluates to true.',
        DefaultResult: 'The value to return if no condition evaluates to true. If you omit this argument, the function returns blank.'
    },
    Max: {
        Table: 'Table to operate on.',
        NumericFormula: 'Formula to evaluate for each record. The result is used for the aggregation.'
    },
    Min: {
        Table: 'Table to operate on.',
        NumericFormula: 'Formula to evaluate for each record. The result is used for the aggregation.'
    },
    Sequence: {
        Records: 'Number of records to create; must be between 0 and 50,000.',
        Start: 'Starting number for the sequence. Defaults to 1.',
        Step: 'Increment for each successive number in the sequence. Defaults to 1.'
    },
    StdevP: {
        Table: 'Table to operate on.',
        NumericFormula: 'Formula to evaluate for each record. The result is used for the aggregation.'
    },
    Sum: {
        Table: 'Table to operate on.',
        NumericFormula: 'Formula to evaluate for each record. The result is used for the aggregation.'
    },
    VarP: {
        Table: 'Table to operate on.',
        NumericFormula: 'Formula to evaluate for each record. The result is used for the aggregation.'
    }
};

function createFunction(name: string, ...parameterLists: string[]): PowerFxFunction {
    return {
        name,
        signatures: (parameterLists.length > 0 ? parameterLists : ['']).map(parameterList => {
            const parameters: PowerFxParameter[] = [];
            for (const parameter of parameterList.split(',')) {
                const trimmedParameter = parameter.trim();
                if (!trimmedParameter) {
                    continue;
                }
                if (trimmedParameter === '...') {
                    const lastParameter = parameters.at(-1);
                    if (lastParameter) {
                        lastParameter.variadic = true;
                    }
                    continue;
                }
                const variadic = trimmedParameter.endsWith('...');
                const optional = trimmedParameter.endsWith('?');
                parameters.push({
                    name: trimmedParameter.replace(/[?.]+$/, ''),
                    optional,
                    variadic,
                    description: PARAMETER_DESCRIPTIONS[name]?.[trimmedParameter.replace(/[?.]+$/, '')]
                });
            }
            return {parameters};
        })
    };
}

// Names and argument shapes follow the PAC CLI formula reference.
export const POWERFX_FUNCTIONS: PowerFxFunction[] = [
    createFunction('Abs', 'Number'),
    createFunction('Acos', 'Number'),
    createFunction('Acot', 'Number'),
    createFunction('AddColumns', 'Table,ColumnName,Formula,...'),
    createFunction('And', 'Condition1,Condition2,...'),
    createFunction('Asin', 'Number'),
    createFunction('AsType', 'Record,EntityType'),
    createFunction('Atan', 'Number'),
    createFunction('Atan2', 'Y,X'),
    createFunction('Average', 'Table,NumericFormula'),
    createFunction('Blank'),
    createFunction('Boolean', 'Text'),
    createFunction('Char', 'CharacterCode'),
    createFunction('Clear', 'DataSource'),
    createFunction('ClearCollect', 'Collection,Item,...'),
    createFunction('Coalesce', 'Value1,Value2,...'),
    createFunction('Collect', 'DataSource,Item,...'),
    createFunction('ColorFade', 'Color,FadeAmount'),
    createFunction('ColorValue', 'ColorString'),
    createFunction('Column', 'Table,ColumnName'),
    createFunction('ColumnNames', 'Table'),
    createFunction('Concat', 'Table,Formula,Separator?'),
    createFunction('Concatenate', 'Text1,Text2,...'),
    createFunction('Cos', 'Angle'),
    createFunction('Cot', 'Angle'),
    createFunction('Count', 'Table'),
    createFunction('CountA', 'Table'),
    createFunction('CountIf', 'Table,Formula,...'),
    createFunction('CountRows', 'Table'),
    createFunction('Date', 'Year,Month,Day'),
    createFunction('DateAdd', 'StartDateTime,NumberOfUnits,TimeUnit?'),
    createFunction('DateDiff', 'StartDateTime,EndDateTime,TimeUnit?'),
    createFunction('DateTime', 'Year,Month,Day,Hour,Minute,Second'),
    createFunction('DateTimeValue', 'Text,Language?'),
    createFunction('DateValue', 'Text,Language?'),
    createFunction('Day', 'DateTime'),
    createFunction('Dec2Hex', 'Number,Digits?'),
    createFunction('Decimal', 'Text'),
    createFunction('Degrees', 'Angle'),
    createFunction('Distinct', 'Table,Formula'),
    createFunction('DropColumns', 'Table,ColumnName,...'),
    createFunction('EDate', 'StartDate,Months'),
    createFunction('Empty'),
    createFunction('EncodeHTML', 'Text'),
    createFunction('EncodeUrl', 'Text'),
    createFunction('EndsWith', 'Text,EndText'),
    createFunction('EOMonth', 'StartDate,Months'),
    createFunction('Error', 'ErrorRecord?'),
    createFunction('Exit'),
    createFunction('Exp', 'Power'),
    createFunction('Filter', 'Table,Formula,...'),
    createFunction('Find', 'FindText,WithinText,StartPosition?'),
    createFunction('First', 'Table'),
    createFunction('FirstN', 'Table,Count'),
    createFunction('Float', 'Text'),
    createFunction('ForAll', 'Table,Formula'),
    createFunction('GUID', 'Text?'),
    createFunction('Help', 'FunctionName?'),
    createFunction('Hex2Dec', 'HexString'),
    createFunction('Hour', 'DateTime'),
    createFunction('If', 'Condition,ThenResult,DefaultResult?', 'Condition,ThenResult,Condition,ThenResult,DefaultResult?,...'),
    createFunction('IfError', 'Value,Replacement,Value,Replacement,...'),
    createFunction('Index', 'Table,Index'),
    createFunction('Int', 'Number'),
    createFunction('IsBlank', 'Value'),
    createFunction('IsBlankOrError', 'Value'),
    createFunction('IsEmpty', 'Table'),
    createFunction('IsError', 'Value'),
    createFunction('IsMatch', 'Text,Pattern,Options?'),
    createFunction('IsNumeric', 'Text'),
    createFunction('IsToday', 'DateTime'),
    createFunction('JSON', 'Value,Format?'),
    createFunction('Language'),
    createFunction('Last', 'Table'),
    createFunction('LastN', 'Table,Count'),
    createFunction('Left', 'Text,NumberOfCharacters'),
    createFunction('Len', 'Text'),
    createFunction('Ln', 'Number'),
    createFunction('Log', 'Number,Base?'),
    createFunction('LookUp', 'Table,Formula,ReductionFormula?'),
    createFunction('Lower', 'Text'),
    createFunction('Match', 'Text,Pattern,Options?'),
    createFunction('MatchAll', 'Text,Pattern,Options?'),
    createFunction('Max', 'Table,NumericFormula'),
    createFunction('Mid', 'Text,StartPosition,NumberOfCharacters'),
    createFunction('Min', 'Table,NumericFormula'),
    createFunction('Minute', 'DateTime'),
    createFunction('Mod', 'Number,Divisor'),
    createFunction('Month', 'DateTime'),
    createFunction('Not', 'Boolean'),
    createFunction('Notify', 'Message,NotificationType?,Timeout?'),
    createFunction('Now'),
    createFunction('Or', 'Condition1,Condition2,...'),
    createFunction('ParseJSON', 'JSONString,Type?'),
    createFunction('Patch', 'DataSource,BaseRecord,ChangeRecord,...'),
    createFunction('Pi'),
    createFunction('PlainText', 'HTML'),
    createFunction('Power', 'Number,Power'),
    createFunction('Proper', 'Text'),
    createFunction('Radians', 'Angle'),
    createFunction('Rand'),
    createFunction('RandBetween', 'Bottom,Top'),
    createFunction('Refresh', 'DataSource'),
    createFunction('Remove', 'DataSource,Record,...'),
    createFunction('RenameColumns', 'Table,OldColumnName,NewColumnName,...'),
    createFunction('Replace', 'Text,StartPosition,NumberOfCharacters,ReplacementText'),
    createFunction('RGBA', 'Red,Green,Blue,Alpha'),
    createFunction('Right', 'Text,NumberOfCharacters'),
    createFunction('Round', 'Number,NumDigitsAfterDecimal'),
    createFunction('RoundDown', 'Number,NumDigitsAfterDecimal'),
    createFunction('RoundUp', 'Number,NumDigitsAfterDecimal'),
    createFunction('Search', 'Table,SearchString,Column1,...'),
    createFunction('Second', 'DateTime'),
    createFunction('Sequence', 'Records?,Start?,Step?'),
    createFunction('Set', 'Variable,Value'),
    createFunction('ShowColumns', 'Table,ColumnName,...'),
    createFunction('Shuffle', 'Table'),
    createFunction('Sin', 'Angle'),
    createFunction('Sort', 'Table,Formula,SortOrder?'),
    createFunction('SortByColumns', 'Table,ColumnName,SortOrder,...'),
    createFunction('Split', 'Text,Separator'),
    createFunction('Sqrt', 'Number'),
    createFunction('StartsWith', 'Text,StartText'),
    createFunction('StdevP', 'Table,NumericFormula'),
    createFunction('Substitute', 'Text,OldText,NewText,InstanceNumber?'),
    createFunction('Sum', 'Table,NumericFormula'),
    createFunction('Summarize', 'Table,GroupByColumn,...'),
    createFunction('Switch', 'Formula,Match,Result,Match,Result,...,DefaultResult?'),
    createFunction('Table', 'Record,...'),
    createFunction('Tan', 'Angle'),
    createFunction('Text', 'Value,Format?,Language?'),
    createFunction('Time', 'Hour,Minute,Second'),
    createFunction('TimeValue', 'Text,Language?'),
    createFunction('TimeZoneOffset', 'DateTime?'),
    createFunction('Today'),
    createFunction('Trace', 'Message,TraceSeverity?,CustomRecord?'),
    createFunction('Trim', 'Text'),
    createFunction('TrimEnds', 'Text'),
    createFunction('Trunc', 'Number,NumDigitsAfterDecimal?'),
    createFunction('UniChar', 'CharacterCode'),
    createFunction('Upper', 'Text'),
    createFunction('Value', 'Text,Language?'),
    createFunction('VarP', 'Table,NumericFormula'),
    createFunction('Weekday', 'DateTime,StartOfWeek?'),
    createFunction('WeekNum', 'DateTime,StartOfWeek?'),
    createFunction('With', 'Record,Formula'),
    createFunction('Year', 'DateTime')
];

export function getPowerFxFunction(name: string): PowerFxFunction | undefined {
    return POWERFX_FUNCTIONS.find(powerFxFunction => powerFxFunction.name.toLowerCase() === name.toLowerCase());
}
