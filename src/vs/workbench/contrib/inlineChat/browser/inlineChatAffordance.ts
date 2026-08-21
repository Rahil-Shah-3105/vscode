consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { autorun, debouncedObservable, derived, observableSignalFromEvent, observableValue, runOnChange } from '../../../../base/common/observable.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { observableCodeEditor } from '../../../../editor/browser/observableCodeEditor.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { InlineChatConfigKeys, CTX_INLINE_CHAT_AFFORDANCE_VISIBLE } from '../common/inlineChat.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { observableConfigValue } from '../../../../platform/observable/common/platformObservableUtils.js';
import { IChatEntitlementService } from '../../../services/chat/common/chatEntitlementService.js';
import { InlineChatAffordanceWidget } from './inlineChatAffordanceWidget.js';
import { Selection } from '../../../../editor/common/core/selection.js';
import { CursorChangeReason } from '../../../../editor/common/cursorEvents.js';
import { IInlineChatSessionService } from './inlineChatSessionService.js';
import { CodeActionController } from '../../../../editor/contrib/codeAction/browser/codeActionController.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';

type InlineChatAffordanceEvent = {
	mode: string;
	id: string;
	commandId: string;
};

type InlineChatAffordanceClassification = {
	mode: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The affordance mode: editor.' };
	id: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'UUID to correlate shown and selected events.' };
	commandId: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The command that was executed.' };
	owner: 'jrieken';
	comment: 'Tracks when the inline chat affordance is shown or selected.';
};

export class InlineChatAffordance extends Disposable {

	readonly #editor: ICodeEditor;
	readonly #instantiationService: IInstantiationService;
	readonly #selectionData = observableValue<Selection | undefined>(this, undefined);

	constructor(
		editor: ICodeEditor,
		@IInstantiationService instantiationService: IInstantiationService,
		@IConfigurationService configurationService: IConfigurationService,
		@IChatEntitlementService chatEntiteldService: IChatEntitlementService,
		@IInlineChatSessionService inlineChatSessionService: IInlineChatSessionService,
		@ITelemetryService telemetryService: ITelemetryService,
		@IContextKeyService contextKeyService: IContextKeyService,
	) {
		super();
		this.#editor = editor;
		this.#instantiationService = instantiationService;

		const editorObs = observableCodeEditor(this.#editor);
		consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},configurationService=${configurationService},chatEntiteldService=${chatEntiteldService},inlineChatSessionService=${inlineChatSessionService},telemetryService=${telemetryService},contextKeyService=${contextKeyService}): editorObs → ${editorObs}`);
		const affordance = observableConfigValue<'off' | 'editor'>(InlineChatConfigKeys.Affordance, 'off', configurationService);
		consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},configurationService=${configurationService},chatEntiteldService=${chatEntiteldService},inlineChatSessionService=${inlineChatSessionService},telemetryService=${telemetryService},contextKeyService=${contextKeyService}): affordance → ${affordance}`);
		const debouncedSelection = debouncedObservable(editorObs.cursorSelection, 500);
		consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},configurationService=${configurationService},chatEntiteldService=${chatEntiteldService},inlineChatSessionService=${inlineChatSessionService},telemetryService=${telemetryService},contextKeyService=${contextKeyService}): debouncedSelection → ${debouncedSelection}`);

		const selectionData = this.#selectionData;

		const ctxAffordanceVisible = CTX_INLINE_CHAT_AFFORDANCE_VISIBLE.bindTo(contextKeyService);
		consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},configurationService=${configurationService},chatEntiteldService=${chatEntiteldService},inlineChatSessionService=${inlineChatSessionService},telemetryService=${telemetryService},contextKeyService=${contextKeyService}): ctxAffordanceVisible → ${ctxAffordanceVisible}`);
		this._store.add({ dispose: () => ctxAffordanceVisible.reset() });

		let explicitSelection = false;
		consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},configurationService=${configurationService},chatEntiteldService=${chatEntiteldService},inlineChatSessionService=${inlineChatSessionService},telemetryService=${telemetryService},contextKeyService=${contextKeyService}): explicitSelection → ${explicitSelection}`);
		let affordanceId: string | undefined;

		this._store.add(runOnChange(editorObs.selections, (value, _prev, events) => {
			explicitSelection = events.every(e => e.reason === CursorChangeReason.Explicit);
			if (!value || value.length !== 1 || value[0].isEmpty() || !explicitSelection) {
				selectionData.set(undefined, undefined);
			}
		}));

		this._store.add(autorun(r => {
			const value = debouncedSelection.read(r);
			consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},configurationService=${configurationService},chatEntiteldService=${chatEntiteldService},inlineChatSessionService=${inlineChatSessionService},telemetryService=${telemetryService},contextKeyService=${contextKeyService}): value → ${value}`);
			if (!value || value.isEmpty() || !explicitSelection || this.#editor.getModel()?.getValueInRange(value).match(/^\s+$/)) {
				selectionData.set(undefined, undefined);
				affordanceId = undefined;
				return;
			}
			affordanceId = generateUuid();
			const mode = affordance.read(undefined);
			if (mode === 'editor') {
				telemetryService.publicLog2<InlineChatAffordanceEvent, InlineChatAffordanceClassification>('inlineChatAffordance/shown', { mode, id: affordanceId, commandId: '' });
			}
			selectionData.set(value, undefined);
		}));

		this._store.add(autorun(r => {
			if (chatEntiteldService.sentimentObs.read(r).hidden) {
				selectionData.set(undefined, undefined);
			}
		}));

		const hasSessionObs = derived(r => {
			observableSignalFromEvent(this, inlineChatSessionService.onDidChangeSessions).read(r);
			const model = editorObs.model.read(r);
			return model ? inlineChatSessionService.getSessionByTextModel(model.uri) !== undefined : false;
		});

		this._store.add(autorun(r => {
			if (hasSessionObs.read(r)) {
				selectionData.set(undefined, undefined);
			}
		}));

		// Hide when the editor context menu shows
		this._store.add(this.#editor.onContextMenu(() => {
			selectionData.set(undefined, undefined);
		}));

		// Hide when the editor loses focus (e.g., switching tabs in notebooks)
		this._store.add(autorun(r => {
			if (!editorObs.isFocused.read(r)) {
				selectionData.set(undefined, undefined);
			}
		}));

		this._store.add(autorun(r => {
			const sel = selectionData.read(r);
			consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},configurationService=${configurationService},chatEntiteldService=${chatEntiteldService},inlineChatSessionService=${inlineChatSessionService},telemetryService=${telemetryService},contextKeyService=${contextKeyService}): sel → ${sel}`);
			const mode = affordance.read(r);
			ctxAffordanceVisible.set(sel !== undefined && mode === 'editor');
		}));

		const editorAffordance = this.#instantiationService.createInstance(
			InlineChatAffordanceWidget,
			this.#editor,
			derived(r => affordance.read(r) === 'editor' ? selectionData.read(r) : undefined)
		);
		this._store.add(editorAffordance);
		consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},configurationService=${configurationService},chatEntiteldService=${chatEntiteldService},inlineChatSessionService=${inlineChatSessionService},telemetryService=${telemetryService},contextKeyService=${contextKeyService}): editorAffordance → ${editorAffordance}`);

		this._store.add(editorAffordance.onDidRunAction(commandId => {
			if (affordanceId) {
				telemetryService.publicLog2<InlineChatAffordanceEvent, InlineChatAffordanceClassification>('inlineChatAffordance/selected', { mode: affordance.get(), id: affordanceId, commandId });
			}
		}));

		this._store.add(autorun(r => {
			const mode = affordance.read(r);
			consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},configurationService=${configurationService},chatEntiteldService=${chatEntiteldService},inlineChatSessionService=${inlineChatSessionService},telemetryService=${telemetryService},contextKeyService=${contextKeyService}): mode → ${mode}`);
			const hideWithSelection = mode === 'editor';
			consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService},configurationService=${configurationService},chatEntiteldService=${chatEntiteldService},inlineChatSessionService=${inlineChatSessionService},telemetryService=${telemetryService},contextKeyService=${contextKeyService}): hideWithSelection → ${hideWithSelection}`);
			const controller = CodeActionController.get(this.#editor);
			if (controller) {
				controller.onlyLightBulbWithEmptySelection = hideWithSelection;
			}
		}));

	}

	dismiss(): void {
		consoleObservableLogger.debug('>>> Entering dismiss()');
		this.#selectionData.set(undefined, undefined);
		consoleObservableLogger.debug('<<< Exiting dismiss()');
	}
}
