/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as vscode from 'vscode';
import logger from "./utils/logger.js";

declare function require(path: string): any;

const markdownMathSetting = 'markdown.math';

export function activate(context: vscode.ExtensionContext) {
	function isEnabled(): boolean {
		logger.debug('>>> Entering isEnabled()');
		const config = vscode.workspace.getConfiguration('markdown');
		logger.debug(`isEnabled(): config → ${config}`);
		return config.get<boolean>('math.enabled', true);
	}

	function getMacros(): { [key: string]: string } {
		logger.debug('>>> Entering getMacros()');
		const config = vscode.workspace.getConfiguration('markdown');
		logger.debug(`getMacros(): config → ${config}`);
		return config.get<{ [key: string]: string }>('math.macros', {});
	}

	vscode.workspace.onDidChangeConfiguration(e => {
		if (e.affectsConfiguration(markdownMathSetting)) {
			vscode.commands.executeCommand('markdown.api.reloadPlugins');
		}
	}, undefined, context.subscriptions);

	return {
		extendMarkdownIt(md: any) {
			logger.debug(`>>> Entering extendMarkdownIt(md=${md})`);
			if (isEnabled()) {
				const katex = require('@vscode/markdown-it-katex').default;
				logger.debug(`extendMarkdownIt(md=${md}): katex → ${katex}`);
				const settingsMacros = getMacros();
				logger.debug(`extendMarkdownIt(md=${md}): settingsMacros → ${settingsMacros}`);
				const options = {
					enableFencedBlocks: true,
					globalGroup: true,
					macros: { ...settingsMacros }
				};
				md.core.ruler.push('reset-katex-macros', () => {
					options.macros = { ...settingsMacros };
				});
			logger.debug(`<<< Exiting extendMarkdownIt(md=${md})`);
				return md.use(katex, options);
			}
			return md;
		}
	};
}