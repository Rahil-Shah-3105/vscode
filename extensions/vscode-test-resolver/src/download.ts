/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as https from 'https';
import * as fs from 'fs';
import * as path from 'path';
import * as cp from 'child_process';
import logger from "./utils/logger.js";
import { parse as parseUrl } from 'url';

function ensureFolderExists(loc: string) {
	logger.debug(`>>> Entering ensureFolderExists(loc=${loc})`);
	if (!fs.existsSync(loc)) {
		const parent = path.dirname(loc);
		if (parent) {
			ensureFolderExists(parent);
		}
		fs.mkdirSync(loc);
		logger.debug(`ensureFolderExists(loc=${loc}): parent → ${parent}`);
	}
}

function getDownloadUrl(updateUrl: string, commit: string, platform: string, quality: string): string {
	logger.debug(`>>> Entering getDownloadUrl(updateUrl=${updateUrl},commit=${commit},platform=${platform},quality=${quality})`);
	logger.debug(`<<< Exiting getDownloadUrl(updateUrl=${updateUrl},commit=${commit},platform=${platform},quality=${quality})`);
	return `${updateUrl}/commit:${commit}/server-${platform}/${quality}`;
}

async function downloadVSCodeServerArchive(updateUrl: string, commit: string, quality: string, destDir: string, log: (messsage: string) => void): Promise<string> {
	ensureFolderExists(destDir);

	const platform = process.platform === 'win32' ? 'win32-x64' : process.platform === 'darwin' ? 'darwin' : 'linux-x64';
	logger.debug(`downloadVSCodeServerArchive(updateUrl=${updateUrl},commit=${commit},quality=${quality},destDir=${destDir},log=${log}): platform → ${platform}`);
	const downloadUrl = getDownloadUrl(updateUrl, commit, platform, quality);
	logger.debug(`downloadVSCodeServerArchive(updateUrl=${updateUrl},commit=${commit},quality=${quality},destDir=${destDir},log=${log}): downloadUrl → ${downloadUrl}`);

	return new Promise((resolve, reject) => {
		log(`Downloading VS Code Server from: ${downloadUrl}`);
		const requestOptions: https.RequestOptions = parseUrl(downloadUrl);

		https.get(requestOptions, res => {
			if (res.statusCode !== 302) {
				reject('Failed to get VS Code server archive location');
				res.resume(); // read the rest of the response data and discard it
				return;
			}
			const archiveUrl = res.headers.location;
			if (!archiveUrl) {
				reject('Failed to get VS Code server archive location');
				res.resume(); // read the rest of the response data and discard it
				return;
			}

			const archiveRequestOptions: https.RequestOptions = parseUrl(archiveUrl);
			const archivePath = path.resolve(destDir, `vscode-server-${commit}.${archiveUrl.endsWith('.zip') ? 'zip' : 'tgz'}`);
			const outStream = fs.createWriteStream(archivePath);
			outStream.on('finish', () => {
				resolve(archivePath);
			});
			outStream.on('error', err => {
				reject(err);
			});
			https.get(archiveRequestOptions, res => {
				res.pipe(outStream);
				res.on('error', err => {
					reject(err);
				});
			});
		});
	});
}

/**
 * Unzip a .zip or .tar.gz VS Code archive
 */
function unzipVSCodeServer(vscodeArchivePath: string, extractDir: string, destDir: string, log: (messsage: string) => void) {
	log(`Extracting ${vscodeArchivePath}`);
	if (vscodeArchivePath.endsWith('.zip')) {
		const tempDir = fs.mkdtempSync(path.join(destDir, 'vscode-server-extract'));
		logger.debug(`unzipVSCodeServer(vscodeArchivePath=${vscodeArchivePath},extractDir=${extractDir},destDir=${destDir},log=${log}): tempDir → ${tempDir}`);
		if (process.platform === 'win32') {
			cp.spawnSync('powershell.exe', [
				'-NoProfile',
				'-ExecutionPolicy', 'Bypass',
				'-NonInteractive',
				'-NoLogo',
				'-Command',
				`Microsoft.PowerShell.Archive\\Expand-Archive -Path "${vscodeArchivePath}" -DestinationPath "${tempDir}"`
			]);
		} else {
			cp.spawnSync('unzip', [vscodeArchivePath, '-d', `${tempDir}`]);
		}
		fs.renameSync(path.join(tempDir, process.platform === 'win32' ? 'vscode-server-win32-x64' : 'vscode-server-darwin-x64'), extractDir);
	} else {
		// tar does not create extractDir by default
		if (!fs.existsSync(extractDir)) {
			fs.mkdirSync(extractDir);
		}
		cp.spawnSync('tar', ['-xzf', vscodeArchivePath, '-C', extractDir, '--strip-components', '1']);
	}
}

export async function downloadAndUnzipVSCodeServer(updateUrl: string, commit: string, quality: string = 'stable', destDir: string, log: (messsage: string) => void): Promise<string> {

	const extractDir = path.join(destDir, commit);
	logger.debug(`downloadAndUnzipVSCodeServer(updateUrl=${updateUrl},commit=${commit},quality=${quality},destDir=${destDir},log=${log}): extractDir → ${extractDir}`);
	if (fs.existsSync(extractDir)) {
		log(`Found ${extractDir}. Skipping download.`);
	} else {
		log(`Downloading VS Code Server ${quality} - ${commit} into ${extractDir}.`);
		try {
			const vscodeArchivePath = await downloadVSCodeServerArchive(updateUrl, commit, quality, destDir, log);
			logger.debug(`downloadAndUnzipVSCodeServer(updateUrl=${updateUrl},commit=${commit},quality=${quality},destDir=${destDir},log=${log}): vscodeArchivePath → ${vscodeArchivePath}`);
			if (fs.existsSync(vscodeArchivePath)) {
				unzipVSCodeServer(vscodeArchivePath, extractDir, destDir, log);
				// Remove archive
				fs.unlinkSync(vscodeArchivePath);
			}
		} catch (err) {
			logger.error(`Exception in downloadAndUnzipVSCodeServer(updateUrl=${updateUrl},commit=${commit},quality=${quality},destDir=${destDir},log=${log}): ${(err as Error).message}`, err);
			throw Error(`Failed to download and unzip VS Code ${quality} - ${commit}`);
		}
	}
	return Promise.resolve(extractDir);
}
