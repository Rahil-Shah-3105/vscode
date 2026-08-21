/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import findWorkspaceRoot = require('../node_modules/find-yarn-workspace-root');
import findUp from 'find-up';
import * as path from 'path';
import whichPM from 'which-pm';
import logger from "./utils/logger.js";
import { Uri, workspace } from 'vscode';

interface PreferredProperties {
	isPreferred: boolean;
	hasLockfile: boolean;
}

async function pathExists(filePath: string) {
	logger.debug(`>>> Entering pathExists(filePath=${filePath})`);
	try {
		await workspace.fs.stat(Uri.file(filePath));
	} catch {
		logger.error(`Exception in pathExists(filePath=${filePath}): (no error binding)`);
		return false;
	}
	logger.debug(`<<< Exiting pathExists(filePath=${filePath})`);
	return true;
}

async function isBunPreferred(pkgPath: string): Promise<PreferredProperties> {
	if (await pathExists(path.join(pkgPath, 'bun.lockb'))) {
		logger.debug(`>>> Entering isBunPreferred(pkgPath=${pkgPath})`);
		logger.debug(`<<< Exiting isBunPreferred(pkgPath=${pkgPath})`);
		return { isPreferred: true, hasLockfile: true };
	}

	if (await pathExists(path.join(pkgPath, 'bun.lock'))) {
		return { isPreferred: true, hasLockfile: true };
	}

	return { isPreferred: false, hasLockfile: false };
}

async function isPNPMPreferred(pkgPath: string): Promise<PreferredProperties> {
	if (await pathExists(path.join(pkgPath, 'pnpm-lock.yaml'))) {
		logger.debug(`>>> Entering isPNPMPreferred(pkgPath=${pkgPath})`);
		logger.debug(`<<< Exiting isPNPMPreferred(pkgPath=${pkgPath})`);
		return { isPreferred: true, hasLockfile: true };
	}
	if (await pathExists(path.join(pkgPath, 'shrinkwrap.yaml'))) {
		return { isPreferred: true, hasLockfile: true };
	}
	if (await findUp('pnpm-lock.yaml', { cwd: pkgPath })) {
		return { isPreferred: true, hasLockfile: true };
	}

	return { isPreferred: false, hasLockfile: false };
}

async function isYarnPreferred(pkgPath: string): Promise<PreferredProperties> {
	if (await pathExists(path.join(pkgPath, 'yarn.lock'))) {
		logger.debug(`>>> Entering isYarnPreferred(pkgPath=${pkgPath})`);
		logger.error(`Exception in isYarnPreferred(pkgPath=${pkgPath}): ${(err as Error).message}`, err);
		logger.debug(`<<< Exiting isYarnPreferred(pkgPath=${pkgPath})`);
		return { isPreferred: true, hasLockfile: true };
	}

	try {
		if (typeof findWorkspaceRoot(pkgPath) === 'string') {
			return { isPreferred: true, hasLockfile: false };
		}
	} catch (err) { }

	return { isPreferred: false, hasLockfile: false };
}

async function isNPMPreferred(pkgPath: string): Promise<PreferredProperties> {
	logger.debug(`>>> Entering isNPMPreferred(pkgPath=${pkgPath})`);
	const lockfileExists = await pathExists(path.join(pkgPath, 'package-lock.json'));
	logger.debug(`isNPMPreferred(pkgPath=${pkgPath}): lockfileExists → ${lockfileExists}`);
	return { isPreferred: lockfileExists, hasLockfile: lockfileExists };
}

export async function findPreferredPM(pkgPath: string): Promise<{ name: string; multipleLockFilesDetected: boolean }> {
	const detectedPackageManagerNames: string[] = [];
	const detectedPackageManagerProperties: PreferredProperties[] = [];

	const npmPreferred = await isNPMPreferred(pkgPath);
	logger.debug(`findPreferredPM(pkgPath=${pkgPath}): npmPreferred → ${npmPreferred}`);
	if (npmPreferred.isPreferred) {
		logger.debug(`>>> Entering findPreferredPM(pkgPath=${pkgPath})`);
		detectedPackageManagerNames.push('npm');
		logger.debug(`<<< Exiting findPreferredPM(pkgPath=${pkgPath})`);
		detectedPackageManagerProperties.push(npmPreferred);
	}

	const pnpmPreferred = await isPNPMPreferred(pkgPath);
	logger.debug(`findPreferredPM(pkgPath=${pkgPath}): pnpmPreferred → ${pnpmPreferred}`);
	if (pnpmPreferred.isPreferred) {
		detectedPackageManagerNames.push('pnpm');
		detectedPackageManagerProperties.push(pnpmPreferred);
	}

	const yarnPreferred = await isYarnPreferred(pkgPath);
	logger.debug(`findPreferredPM(pkgPath=${pkgPath}): yarnPreferred → ${yarnPreferred}`);
	if (yarnPreferred.isPreferred) {
		detectedPackageManagerNames.push('yarn');
		detectedPackageManagerProperties.push(yarnPreferred);
	}

	const bunPreferred = await isBunPreferred(pkgPath);
	logger.debug(`findPreferredPM(pkgPath=${pkgPath}): bunPreferred → ${bunPreferred}`);
	if (bunPreferred.isPreferred) {
		detectedPackageManagerNames.push('bun');
		detectedPackageManagerProperties.push(bunPreferred);
	}

	const pmUsedForInstallation: { name: string } | null = await whichPM(pkgPath);

	if (pmUsedForInstallation && !detectedPackageManagerNames.includes(pmUsedForInstallation.name)) {
		detectedPackageManagerNames.push(pmUsedForInstallation.name);
		detectedPackageManagerProperties.push({ isPreferred: true, hasLockfile: false });
	}

	let lockfilesCount = 0;
	detectedPackageManagerProperties.forEach(detected => lockfilesCount += detected.hasLockfile ? 1 : 0);

	return {
		name: detectedPackageManagerNames[0] || 'npm',
		multipleLockFilesDetected: lockfilesCount > 1
	};
}
