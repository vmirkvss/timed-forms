import { buildReadingStudy } from '../src/templates/readingStudy';
const t = buildReadingStudy();
process.stdout.write(JSON.stringify(t));
