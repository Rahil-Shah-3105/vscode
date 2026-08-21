/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IJSONSchema } from '../../../../base/common/jsonSchema.js';

export function applyDeprecatedVariableMessage(schema: IJSONSchema) {
	consoleObservableLogger.debug(`>>> Entering applyDeprecatedVariableMessage(schema=${schema})`);
	schema.pattern = schema.pattern || '^(?!.*\\$\\{(env|config|command)\\.)';
	schema.patternErrorMessage = schema.patternErrorMessage ||
		nls.localize('deprecatedVariables', "'env.', 'config.' and 'command.' are deprecated, use 'env:', 'config:' and 'command:' instead.");
		consoleObservableLogger.debug(`<<< Exiting applyDeprecatedVariableMessage(schema=${schema})`);
		consoleObservableLogger.debug(`applyDeprecatedVariableMessage(schema=${schema}): schema.patternErrorMessage → ${schema.patternErrorMessage}`);
}