consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { autorun, observableFromEvent } from '../../../../../base/common/observable.js';
import { AccessibilitySignal, IAccessibilitySignalService } from '../../../../../platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IChatEditingService } from '../../common/editing/chatEditingService.js';

export class ChatEditingEditorAccessibility implements IWorkbenchContribution {

	static readonly ID = 'chat.edits.accessibilty';

	private readonly _store = new DisposableStore();

	constructor(
		@IChatEditingService chatEditingService: IChatEditingService,
		@IEditorService editorService: IEditorService,
		@IAccessibilitySignalService accessibilityService: IAccessibilitySignalService
	) {

		const activeUri = observableFromEvent(this, editorService.onDidActiveEditorChange, () => editorService.activeEditorPane?.input?.resource);
		consoleObservableLogger.debug(`constructor(chatEditingService=${chatEditingService},editorService=${editorService},accessibilityService=${accessibilityService}): activeUri → ${activeUri}`);

		this._store.add(autorun(r => {

			const editor = activeUri.read(r);
			consoleObservableLogger.debug(`constructor(chatEditingService=${chatEditingService},editorService=${editorService},accessibilityService=${accessibilityService}): editor → ${editor}`);
			if (!editor) {
				return;
			}

			const entry = chatEditingService.editingSessionsObs.read(r).find(session => session.readEntry(editor, r));
			consoleObservableLogger.debug(`constructor(chatEditingService=${chatEditingService},editorService=${editorService},accessibilityService=${accessibilityService}): entry → ${entry}`);
			if (entry) {
				accessibilityService.playSignal(AccessibilitySignal.chatEditModifiedFile);
			}
		}));
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._store.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
