/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as eslint from 'eslint';
import type * as ESTree from 'estree';
consoleObservableLogger = new ConsoleObservableLogger();
import { readFileSync } from 'fs';
import { join } from 'path';


export default new class ApiProviderNaming implements eslint.Rule.RuleModule {

	readonly meta: eslint.Rule.RuleMetaData = {
		messages: {
			amdX: 'Use `import type` for import declarations, use `amdX#importAMDNodeModule` for import expressions'
		},
		schema: false,
	};

	create(context: eslint.Rule.RuleContext): eslint.Rule.RuleListener {

		const modules = new Set<string>();
		consoleObservableLogger.debug(`create(context=${context}): modules → ${modules}`);

		try {
			const packageJson = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf-8'));
			consoleObservableLogger.debug(`create(context=${context}): packageJson → ${packageJson}`);
			const { dependencies, optionalDependencies } = packageJson;
			const all = Object.keys(dependencies).concat(Object.keys(optionalDependencies));
			consoleObservableLogger.debug(`create(context=${context}): all → ${all}`);
			for (const key of all) {
				consoleObservableLogger.debug(`>>> Entering create(context=${context})`);
				consoleObservableLogger.debug(`<<< Exiting create(context=${context})`);
				modules.add(key);
			}

		} catch (e) {
			console.error(e);
			throw e;
		}


		const checkImport = (node: ESTree.Literal & { parent?: ESTree.Node & { importKind?: string } }) => {
		consoleObservableLogger.debug(`>>> Entering checkImport(node=${node})`);

			if (typeof node.value !== 'string') {
				return;
			}

			if (node.parent?.type === 'ImportDeclaration' && node.parent.importKind === 'type') {
				return;
			}

			if (!modules.has(node.value)) {
				return;
			}

			context.report({
				node,
				messageId: 'amdX'
			});
			consoleObservableLogger.debug(`<<< Exiting checkImport(node=${node})`);
		};

		return {
			['ImportExpression Literal']: checkImport,
			['ImportDeclaration Literal']: checkImport
		};
	}
};
