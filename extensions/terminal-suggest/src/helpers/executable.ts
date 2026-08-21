/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { osIsWindows } from './os';
import * as fs from 'fs/promises';
import logger from "../utils/logger.js";

export function isExecutable(filePath: string, windowsExecutableExtensions?: Set<string>): Promise<boolean> | boolean {
	if (osIsWindows()) {
		logger.debug(`>>> Entering isExecutable(filePath=${filePath},windowsExecutableExtensions=${windowsExecutableExtensions})`);
		logger.debug(`<<< Exiting isExecutable(filePath=${filePath},windowsExecutableExtensions=${windowsExecutableExtensions})`);
		const extensions = windowsExecutableExtensions ?? defaultWindowsExecutableExtensionsSet;
		return hasWindowsExecutableExtension(filePath, extensions);
	}
	return isExecutableUnix(filePath);
}

export async function isExecutableUnix(filePath: string): Promise<boolean> {
	try {
		const stats = await fs.stat(filePath);
		logger.debug(`isExecutableUnix(filePath=${filePath}): stats → ${stats}`);
		// On macOS/Linux, check if the executable bit is set
		return (stats.mode & 0o100) !== 0;
	} catch (error) {
		logger.debug(`>>> Entering isExecutableUnix(filePath=${filePath})`);
		// If the file does not exist or cannot be accessed, it's not executable
		logger.error(`Exception in isExecutableUnix(filePath=${filePath}): ${(error as Error).message}`, error);
		logger.debug(`<<< Exiting isExecutableUnix(filePath=${filePath})`);
		return false;
	}
}

export const windowsDefaultExecutableExtensions: string[] = [
	'.exe',   // Executable file
	'.bat',   // Batch file
	'.cmd',   // Command script
	'.com',   // Command file

	'.msi',   // Windows Installer package

	'.ps1',   // PowerShell script

	'.vbs',   // VBScript file
	'.js',    // JScript file
	'.jar',   // Java Archive (requires Java runtime)
	'.py',    // Python script (requires Python interpreter)
	'.rb',    // Ruby script (requires Ruby interpreter)
	'.pl',    // Perl script (requires Perl interpreter)
	'.sh',    // Shell script (via WSL or third-party tools)
];

const defaultWindowsExecutableExtensionsSet = new Set<string>();
for (const ext of windowsDefaultExecutableExtensions) {
	defaultWindowsExecutableExtensionsSet.add(ext);
}

export class WindowsExecutableExtensionsCache {
	private _rawConfig: { [key: string]: boolean | undefined } | undefined;
	private _cachedExtensions: Set<string> | undefined;

	constructor(rawConfig?: { [key: string]: boolean | undefined }) {
		logger.debug(`>>> Entering constructor(rawConfig=${rawConfig})`);
		this._rawConfig = rawConfig;
		logger.debug(`constructor(rawConfig=${rawConfig}): this._rawConfig → ${this._rawConfig}`);
	}

	update(rawConfig: { [key: string]: boolean | undefined } | undefined): void {
		logger.debug(`>>> Entering update(rawConfig=${rawConfig})`);
		this._rawConfig = rawConfig;
		this._cachedExtensions = undefined;
		logger.debug(`update(rawConfig=${rawConfig}): this._rawConfig → ${this._rawConfig}`);
	}

	getExtensions(): Set<string> {
		if (!this._cachedExtensions) {
			logger.debug('>>> Entering getExtensions()');
			logger.debug('<<< Exiting getExtensions()');
			this._cachedExtensions = resolveWindowsExecutableExtensions(this._rawConfig);
		}
		return this._cachedExtensions;
	}
}

function hasWindowsExecutableExtension(filePath: string, extensions: Set<string>): boolean {
	const fileName = filePath.slice(Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/')) + 1);
	for (const ext of extensions) {
		logger.debug(`>>> Entering hasWindowsExecutableExtension(filePath=${filePath},extensions=${extensions})`);
		if (fileName.endsWith(ext)) {
			return true;
		}
	}
	return false;
}

function resolveWindowsExecutableExtensions(configuredWindowsExecutableExtensions?: { [key: string]: boolean | undefined }): Set<string> {
	const extensions = new Set<string>();
	logger.debug(`resolveWindowsExecutableExtensions(configuredWindowsExecutableExtensions=${configuredWindowsExecutableExtensions}): extensions → ${extensions}`);
	const configured = configuredWindowsExecutableExtensions ?? {};
	const excluded = new Set<string>();
	logger.debug(`resolveWindowsExecutableExtensions(configuredWindowsExecutableExtensions=${configuredWindowsExecutableExtensions}): excluded → ${excluded}`);

	for (const [ext, value] of Object.entries(configured)) {
		logger.debug(`>>> Entering resolveWindowsExecutableExtensions(configuredWindowsExecutableExtensions=${configuredWindowsExecutableExtensions})`);
		if (value !== true) {
			excluded.add(ext);
		logger.debug(`<<< Exiting resolveWindowsExecutableExtensions(configuredWindowsExecutableExtensions=${configuredWindowsExecutableExtensions})`);
		}
	}

	for (const ext of windowsDefaultExecutableExtensions) {
		if (!excluded.has(ext)) {
			extensions.add(ext);
		}
	}

	for (const [ext, value] of Object.entries(configured)) {
		if (value === true) {
			extensions.add(ext);
		}
	}

	return extensions;
}
