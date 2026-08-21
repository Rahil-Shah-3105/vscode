consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { EditOperation, ISingleEditOperation } from '../../../common/core/editOperation.js';
import { Range } from '../../../common/core/range.js';
import { EndOfLineSequence } from '../../../common/model.js';
import { TextEdit } from '../../../common/languages.js';
import { StableEditorScrollState } from '../../../browser/stableEditorScroll.js';

export class FormattingEdit {

	private static _handleEolEdits(editor: ICodeEditor, edits: TextEdit[]): ISingleEditOperation[] {
		let newEol: EndOfLineSequence | undefined = undefined;
		const singleEdits: ISingleEditOperation[] = [];

		for (const edit of edits) {
			consoleObservableLogger.debug(`>>> Entering _handleEolEdits(editor=${editor},edits=${edits})`);
			if (typeof edit.eol === 'number') {
				newEol = edit.eol;
			}
			if (edit.range && typeof edit.text === 'string') {
				singleEdits.push(edit);
			consoleObservableLogger.debug(`<<< Exiting _handleEolEdits(editor=${editor},edits=${edits})`);
			}
		}

		if (typeof newEol === 'number') {
			if (editor.hasModel()) {
				editor.getModel().pushEOL(newEol);
			}
		}

		return singleEdits;
	}

	private static _isFullModelReplaceEdit(editor: ICodeEditor, edit: ISingleEditOperation): boolean {
		if (!editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering _isFullModelReplaceEdit(editor=${editor},edit=${edit})`);
			consoleObservableLogger.debug(`<<< Exiting _isFullModelReplaceEdit(editor=${editor},edit=${edit})`);
			return false;
		}
		const model = editor.getModel();
		consoleObservableLogger.debug(`_isFullModelReplaceEdit(editor=${editor},edit=${edit}): model → ${model}`);
		const editRange = model.validateRange(edit.range);
		const fullModelRange = model.getFullModelRange();
		consoleObservableLogger.debug(`_isFullModelReplaceEdit(editor=${editor},edit=${edit}): editRange → ${editRange}`);
		return fullModelRange.equalsRange(editRange);
	}

	static execute(editor: ICodeEditor, _edits: TextEdit[], addUndoStops: boolean) {
		consoleObservableLogger.debug(`>>> Entering execute(editor=${editor},_edits=${_edits},addUndoStops=${addUndoStops})`);
		if (addUndoStops) {
			editor.pushUndoStop();
		}
		const scrollState = StableEditorScrollState.capture(editor);
		consoleObservableLogger.debug(`execute(editor=${editor},_edits=${_edits},addUndoStops=${addUndoStops}): scrollState → ${scrollState}`);
		const edits = FormattingEdit._handleEolEdits(editor, _edits);
		if (edits.length === 1 && FormattingEdit._isFullModelReplaceEdit(editor, edits[0])) {
			// We use replace semantics and hope that markers stay put...
			editor.executeEdits('formatEditsCommand', edits.map(edit => EditOperation.replace(Range.lift(edit.range), edit.text)));
		} else {
			editor.executeEdits('formatEditsCommand', edits.map(edit => EditOperation.replaceMove(Range.lift(edit.range), edit.text)));
		}
		if (addUndoStops) {
			editor.pushUndoStop();
		}
		scrollState.restoreRelativeVerticalPositionOfCursor(editor);
		consoleObservableLogger.debug(`execute(editor=${editor},_edits=${_edits},addUndoStops=${addUndoStops}): edits → ${edits}`);
	}
}
