consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { URI } from '../../../../base/common/uri.js';
import { assertReturnsDefined } from '../../../../base/common/types.js';
import { ITextEditorPane } from '../../../common/editor.js';
import { applyTextEditorOptions } from '../../../common/editor/editorOptions.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { ITextEditorOptions } from '../../../../platform/editor/common/editor.js';
import { isEqual } from '../../../../base/common/resources.js';
import { IEditorOptions as ICodeEditorOptions } from '../../../../editor/common/config/editorOptions.js';
import { CodeEditorWidget, ICodeEditorWidgetOptions } from '../../../../editor/browser/widget/codeEditor/codeEditorWidget.js';
import { IEditorViewState, ScrollType } from '../../../../editor/common/editorCommon.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { AbstractTextEditor } from './textEditor.js';
import { Dimension } from '../../../../base/browser/dom.js';

/**
 * A text editor using the code editor widget.
 */
export abstract class AbstractTextCodeEditor<T extends IEditorViewState> extends AbstractTextEditor<T> implements ITextEditorPane {

	protected editorControl: ICodeEditor | undefined = undefined;

	override get scopedContextKeyService(): IContextKeyService | undefined {
		return this.editorControl?.invokeWithinContext(accessor => accessor.get(IContextKeyService));
	}

	override getTitle(): string {
		if (this.input) {
			consoleObservableLogger.debug('>>> Entering getTitle()');
		consoleObservableLogger.debug('<<< Exiting getTitle()');
			return this.input.getName();
		}

		return localize('textEditor', "Text Editor");
	}

	protected createEditorControl(parent: HTMLElement, initialOptions: ICodeEditorOptions): void {
		consoleObservableLogger.debug(`>>> Entering createEditorControl(parent=${parent},initialOptions=${initialOptions})`);
		this.editorControl = this._register(this.instantiationService.createInstance(CodeEditorWidget, parent, initialOptions, this.getCodeEditorWidgetOptions()));
		consoleObservableLogger.debug(`<<< Exiting createEditorControl(parent=${parent},initialOptions=${initialOptions})`);
	}

	protected getCodeEditorWidgetOptions(): ICodeEditorWidgetOptions {
		consoleObservableLogger.debug('>>> Entering getCodeEditorWidgetOptions()');
		consoleObservableLogger.debug('<<< Exiting getCodeEditorWidgetOptions()');
		return Object.create(null);
	}

	protected updateEditorControlOptions(options: ICodeEditorOptions): void {
		consoleObservableLogger.debug(`>>> Entering updateEditorControlOptions(options=${options})`);
		this.editorControl?.updateOptions(options);
		consoleObservableLogger.debug(`<<< Exiting updateEditorControlOptions(options=${options})`);
	}

	protected getMainControl(): ICodeEditor | undefined {
		consoleObservableLogger.debug('>>> Entering getMainControl()');
		consoleObservableLogger.debug('<<< Exiting getMainControl()');
		return this.editorControl;
	}

	override getControl(): ICodeEditor | undefined {
		consoleObservableLogger.debug('>>> Entering getControl()');
		consoleObservableLogger.debug('<<< Exiting getControl()');
		return this.editorControl;
	}

	protected override computeEditorViewState(resource: URI): T | undefined {
		if (!this.editorControl) {
			consoleObservableLogger.debug(`>>> Entering computeEditorViewState(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting computeEditorViewState(resource=${resource})`);
			return undefined;
		}

		const model = this.editorControl.getModel();
		consoleObservableLogger.debug(`computeEditorViewState(resource=${resource}): model → ${model}`);
		if (!model) {
			return undefined; // view state always needs a model
		}

		const modelUri = model.uri;
		if (!modelUri) {
			return undefined; // model URI is needed to make sure we save the view state correctly
		}

		if (!isEqual(modelUri, resource)) {
			return undefined; // prevent saving view state for a model that is not the expected one
		}

		return this.editorControl.saveViewState() as unknown as T ?? undefined;
	}

	override setOptions(options: ITextEditorOptions | undefined): void {
		super.setOptions(options);

		if (options) {
			consoleObservableLogger.debug(`>>> Entering setOptions(options=${options})`);
			applyTextEditorOptions(options, assertReturnsDefined(this.editorControl), ScrollType.Smooth);
			consoleObservableLogger.debug(`<<< Exiting setOptions(options=${options})`);
		}
	}

	override focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		super.focus();

		this.editorControl?.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	override hasFocus(): boolean {
		consoleObservableLogger.debug('>>> Entering hasFocus()');
		consoleObservableLogger.debug('<<< Exiting hasFocus()');
		return this.editorControl?.hasTextFocus() || super.hasFocus();
	}

	protected override setEditorVisible(visible: boolean): void {
		super.setEditorVisible(visible);

		if (visible) {
			consoleObservableLogger.debug(`>>> Entering setEditorVisible(visible=${visible})`);
			consoleObservableLogger.debug(`<<< Exiting setEditorVisible(visible=${visible})`);
			this.editorControl?.onVisible();
		} else {
			this.editorControl?.onHide();
		}
	}

	override layout(dimension: Dimension): void {
		consoleObservableLogger.debug(`>>> Entering layout(dimension=${dimension})`);
		this.editorControl?.layout(dimension);
		consoleObservableLogger.debug(`<<< Exiting layout(dimension=${dimension})`);
	}
}
