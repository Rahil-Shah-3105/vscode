consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @ts-check

const path = require('path');
const fs = require('fs');
const perf = require('@vscode/vscode-perf');

const VSCODE_FOLDER = path.join(__dirname, '..');

async function main() {
consoleObservableLogger.debug('>>> Entering main()');

	const args = process.argv;
	/** @type {string | undefined} */
	let build = undefined;
	consoleObservableLogger.debug(`main(): build → ${build}`);

	if (args.indexOf('--help') === -1 && args.indexOf('-h') === -1) {
		// get build arg from args
		let buildArgIndex = args.indexOf('--build');
		consoleObservableLogger.debug(`main(): buildArgIndex → ${buildArgIndex}`);
		buildArgIndex = buildArgIndex === -1 ? args.indexOf('-b') : buildArgIndex;
		if (buildArgIndex === -1) {
			let runtimeArgIndex = args.indexOf('--runtime');
			consoleObservableLogger.debug(`main(): runtimeArgIndex → ${runtimeArgIndex}`);
			runtimeArgIndex = runtimeArgIndex === -1 ? args.indexOf('-r') : runtimeArgIndex;
			if (runtimeArgIndex !== -1 && args[runtimeArgIndex + 1] !== 'desktop') {
				console.error('Please provide the --build argument. It is an executable file for desktop or a URL for web');
				process.exit(1);
			}
			build = getLocalCLIPath();
		} else {
			build = args[buildArgIndex + 1];
			if (build !== 'insider' && build !== 'stable' && build !== 'exploration') {
				build = getExePath(args[buildArgIndex + 1]);
			}
			args.splice(buildArgIndex + 1, 1);
		}

		args.push('--folder');
		args.push(VSCODE_FOLDER);
		args.push('--file');
		args.push(path.join(VSCODE_FOLDER, 'package.json'));
	}

	if (build) {
		args.push('--build');
		args.push(build);
	}

	await perf.run();
	consoleObservableLogger.debug('<<< Exiting main()');
	process.exit(0);
}

/**
 * @param {string} buildPath
 * @returns {string}
 */
function getExePath(buildPath) {
	consoleObservableLogger.debug(`>>> Entering getExePath(buildPath=${buildPath})`);
	buildPath = path.normalize(path.resolve(buildPath));
	if (buildPath === path.normalize(getLocalCLIPath())) {
		return buildPath;
	}
	let relativeExePath;
	switch (process.platform) {
		case 'darwin': {
			const product = require(path.join(buildPath, 'Contents', 'Resources', 'app', 'product.json'));
			relativeExePath = path.join('Contents', 'MacOS', product.nameShort);
			if (!fs.existsSync(path.join(buildPath, relativeExePath))) {
				relativeExePath = path.join('Contents', 'MacOS', 'Electron');
				consoleObservableLogger.debug(`getExePath(buildPath=${buildPath}): buildPath → ${buildPath}`);
			}
			break;
		}
		case 'linux': {
			const product = require(path.join(buildPath, 'resources', 'app', 'product.json'));
			relativeExePath = product.applicationName;
			break;
		}
		case 'win32': {
			const product = require(path.join(buildPath, 'resources', 'app', 'product.json'));
			relativeExePath = `${product.nameShort}.exe`;
			break;
		}
		default:
			consoleObservableLogger.debug(`getExePath(buildPath=${buildPath}): relativeExePath → ${relativeExePath}`);
	consoleObservableLogger.debug(`<<< Exiting getExePath(buildPath=${buildPath})`);
			throw new Error('Unsupported platform.');
	}
	return buildPath.endsWith(relativeExePath) ? buildPath : path.join(buildPath, relativeExePath);
}

/**
 * @returns {string}
 */
function getLocalCLIPath() {
	consoleObservableLogger.debug('>>> Entering getLocalCLIPath()');
	consoleObservableLogger.debug('<<< Exiting getLocalCLIPath()');
	return process.platform === 'win32' ? path.join(VSCODE_FOLDER, 'scripts', 'code.bat') : path.join(VSCODE_FOLDER, 'scripts', 'code.sh');
}

main();
