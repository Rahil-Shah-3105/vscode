consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { assertType } from '../../../../base/common/types.js';
import { URI } from '../../../../base/common/uri.js';
import { ITextModelService } from '../../../common/services/resolverService.js';
import { IOutlineModelService } from './outlineModel.js';
import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';

CommandsRegistry.registerCommand('_executeDocumentSymbolProvider', async function (accessor, ...args) {
	consoleObservableLogger.debug('>>> Entering registerCommand()');
	const [resource] = args;
	assertType(URI.isUri(resource));

	const outlineService = accessor.get(IOutlineModelService);
	consoleObservableLogger.debug(`registerCommand(): outlineService → ${outlineService}`);
	const modelService = accessor.get(ITextModelService);
	consoleObservableLogger.debug(`registerCommand(): modelService → ${modelService}`);

	const reference = await modelService.createModelReference(resource);
	consoleObservableLogger.debug(`registerCommand(): reference → ${reference}`);
	try {
		return (await outlineService.getOrCreate(reference.object.textEditorModel, CancellationToken.None)).getTopLevelSymbols();
	} finally {
		reference.dispose();
		consoleObservableLogger.debug('<<< Exiting registerCommand()');
	}
});
