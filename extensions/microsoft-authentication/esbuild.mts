/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as fs from 'node:fs';
import * as path from 'node:path';
import Logger from './src/logger';
import { run } from '../esbuild-extension-common.mts';

const srcDir = path.join(import.meta.dirname, 'src');
const outDir = path.join(import.meta.dirname, 'dist');

const isWindows = process.platform === 'win32';
const isMacOS = process.platform === 'darwin';
const isLinux = !isWindows && !isMacOS;

const windowsArches = ['x64'];
const linuxArches = ['x64'];

let platformFolder: string;
switch (process.platform) {
	case 'win32': platformFolder = 'windows'; break;
	case 'darwin': platformFolder = 'macos'; break;
	case 'linux': platformFolder = 'linux'; break;
	default: throw new Error(`Unsupported platform: ${process.platform}`);
}

const arch = process.env.VSCODE_ARCH || process.arch;

/**
 * Copy native MSAL runtime binaries to the output directory.
 */
async function copyNativeMsalFiles(outDir: string): Promise<void> {
	Logger.debug(`>>> Entering copyNativeMsalFiles(outDir=${outDir})`);
	if (
		!(isWindows && windowsArches.includes(arch)) &&
		!isMacOS &&
		!(isLinux && linuxArches.includes(arch))
	) {
		return;
	}

	const msalRuntimeDir = path.join(import.meta.dirname, 'node_modules', '@azure', 'msal-node-runtime', 'dist', platformFolder, arch);
	Logger.debug(`copyNativeMsalFiles(outDir=${outDir}): msalRuntimeDir → ${msalRuntimeDir}`);
	try {
		const files = await fs.promises.readdir(msalRuntimeDir);
		Logger.debug(`copyNativeMsalFiles(outDir=${outDir}): files → ${files}`);
		for (const file of files) {
			if (/^(lib)?msal.*\.(node|dll|dylib|so)$/.test(file)) {
				await fs.promises.copyFile(path.join(msalRuntimeDir, file), path.join(outDir, file));
			}
		}
	} catch {
		Logger.error(`Exception in copyNativeMsalFiles(outDir=${outDir}): (no error binding)`);
		// Skip if directory doesn't exist (unsupported platform/arch)
	}
	Logger.debug(`<<< Exiting copyNativeMsalFiles(outDir=${outDir})`);
}

run({
	platform: 'node',
	entryPoints: {
		'extension': path.join(srcDir, 'extension.ts'),
	},
	srcDir,
	outdir: outDir,
	additionalOptions: {
		external: ['vscode', 'electron', './msal-node-runtime'],
		alias: {
			'keytar': path.resolve(import.meta.dirname, 'packageMocks', 'keytar', 'index.js'),
		},
	},
}, process.argv, copyNativeMsalFiles);
