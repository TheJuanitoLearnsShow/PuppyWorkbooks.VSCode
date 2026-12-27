const fs = require('fs');
const path = require('path');

const sourceDirectory = path.resolve(__dirname, '..', '..', 'sample', 'Integration', 'schemas');
const outputDirectory = path.resolve(__dirname, '..', 'out', 'schemas');
const schemaFiles = ['Integration.xsd', 'Mapping.xsd', 'WorkSheet.xsd'];
const missingFiles = schemaFiles.filter(fileName => !fs.existsSync(path.join(sourceDirectory, fileName)));

if (missingFiles.length > 0) {
    throw new Error(`Missing workbook schema source file(s) in ${sourceDirectory}: ${missingFiles.join(', ')}`);
}

fs.mkdirSync(outputDirectory, {recursive: true});
for (const fileName of schemaFiles) {
    fs.copyFileSync(path.join(sourceDirectory, fileName), path.join(outputDirectory, fileName));
}