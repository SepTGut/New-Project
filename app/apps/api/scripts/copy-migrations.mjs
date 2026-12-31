import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcMigrations = path.resolve(__dirname, '..', 'src', 'db', 'migrations');
const distMigrations = path.resolve(__dirname, '..', 'dist', 'db', 'migrations');

fs.mkdirSync(path.dirname(distMigrations), { recursive: true });
fs.cpSync(srcMigrations, distMigrations, { recursive: true });
