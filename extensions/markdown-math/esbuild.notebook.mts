/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import fse from 'fs-extra';
import path from 'path';
import logger from '../microsoft-authentication/src/logger';
import { run } from '../esbuild-webview-common.mts';

const srcDir = path.join(import.meta.dirname, 'notebook');
const outDir = path.join(import.meta.dirname, 'notebook-out');

function postBuild(outDir: string) {
	logger.debug(`>>> Entering postBuild(outDir=${outDir})`);
	fse.copySync(
		path.join(import.meta.dirname, 'node_modules', 'katex', 'dist', 'katex.min.css'),
		path.join(outDir, 'katex.min.css'));

	const fontsDir = path.join(import.meta.dirname, 'node_modules', 'katex', 'dist', 'fonts');
	logger.debug(`postBuild(outDir=${outDir}): fontsDir → ${fontsDir}`);
	const fontsOutDir = path.join(outDir, 'fonts/');
	logger.debug(`postBuild(outDir=${outDir}): fontsOutDir → ${fontsOutDir}`);

	fse.mkdirSync(fontsOutDir, { recursive: true });

	for (const file of fse.readdirSync(fontsDir)) {
		if (file.endsWith('.woff2')) {
			fse.copyFileSync(path.join(fontsDir, file), path.join(fontsOutDir, file));
		}
	}
	logger.debug(`<<< Exiting postBuild(outDir=${outDir})`);
}

run({
	entryPoints: [
		path.join(srcDir, 'katex.ts'),
	],
	srcDir,
	outdir: outDir,
}, process.argv, postBuild);
