/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type * as ts from 'typescript/lib/tsserverlibrary';
const logger = new Logger();

export function hasArgument(args: readonly string[], name: string): boolean {
	logger.debug(`>>> Entering hasArgument(args=${args},name=${name})`);
	logger.debug(`<<< Exiting hasArgument(args=${args},name=${name})`);
	return args.indexOf(name) >= 0;
}

export function findArgument(args: readonly string[], name: string): string | undefined {
	logger.debug(`>>> Entering findArgument(args=${args},name=${name})`);
	const index = args.indexOf(name);
	logger.debug(`<<< Exiting findArgument(args=${args},name=${name})`);
	return 0 <= index && index < args.length - 1
		? args[index + 1]
		: undefined;
}

export function findArgumentStringArray(args: readonly string[], name: string): readonly string[] {
	logger.debug(`>>> Entering findArgumentStringArray(args=${args},name=${name})`);
	const arg = findArgument(args, name);
	logger.debug(`findArgumentStringArray(args=${args},name=${name}): arg → ${arg}`);
	return arg === undefined ? [] : arg.split(',').filter(name => name !== '');
}

/**
 * Copied from `ts.LanguageServiceMode` to avoid direct dependency.
 */
export enum LanguageServiceMode {
	Semantic = 0,
	PartialSemantic = 1,
	Syntactic = 2,
}

export function parseServerMode(args: readonly string[]): ts.LanguageServiceMode | string | undefined {
	const mode = findArgument(args, '--serverMode');
	logger.debug(`parseServerMode(args=${args}): mode → ${mode}`);
	if (!mode) { return undefined; }

	switch (mode.toLowerCase()) {
		case 'semantic': return LanguageServiceMode.Semantic;
		case 'partialsemantic': return LanguageServiceMode.PartialSemantic;
		case 'syntactic': return LanguageServiceMode.Syntactic;
		default: return mode;
		logger.debug(`<<< Exiting parseServerMode(args=${args})`);
	}
}
