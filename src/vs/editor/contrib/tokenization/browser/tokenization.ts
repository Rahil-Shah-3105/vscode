/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { StopWatch } from '../../../../base/common/stopwatch.js';
import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { EditorAction, registerEditorAction, ServicesAccessor } from '../../../browser/editorExtensions.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();

class ForceRetokenizeAction extends EditorAction {
	constructor() {
		super({
			id: 'editor.action.forceRetokenize',
			label: nls.localize2('forceRetokenize', "Developer: Force Retokenize"),
			precondition: undefined
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	public run(accessor: ServicesAccessor, editor: ICodeEditor): void {
		if (!editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},editor=${editor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},editor=${editor})`);
			return;
		}
		const model = editor.getModel();
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): model → ${model}`);
		model.tokenization.resetTokenization();
		const sw = new StopWatch();
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): sw → ${sw}`);
		model.tokenization.forceTokenization(model.getLineCount());
		sw.stop();
		console.log(`tokenization took ${sw.elapsed()}`);

	}
}

registerEditorAction(ForceRetokenizeAction);
