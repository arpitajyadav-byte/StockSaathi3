import { copyFile } from 'node:fs/promises';

await copyFile('index-react.html', 'index.html');
console.log('Prepared index.html for Vite deployment');
