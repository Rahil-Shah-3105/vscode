/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

require('tsx/cjs');
const logger = require('../../../src/extension/completions-core/vscode-node/lib/src/snippy/logger');
const { enableHotReload, hotRequire } = require('@hediet/node-reload');

enableHotReload({ entryModule: module });

/**
 * @param {import('vscode').ExtensionContext} context
 */
function activate(context) {
	logger.debug(`>>> Entering activate(context=${context})`);
	context.subscriptions.push(hotRequire(module, './extension', ext => new ext.Extension()));
	logger.debug(`<<< Exiting activate(context=${context})`);
}

module.exports = { activate };
