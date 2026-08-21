/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
import { disposableTimeout } from '../../../../base/common/async.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Disposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { noBreakWhitespace } from '../../../../base/common/strings.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import './inlineProgressWidget.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { ContentWidgetPositionPreference, ICodeEditor, IContentWidget, IContentWidgetPosition } from '../../../browser/editorBrowser.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { IPosition } from '../../../common/core/position.js';
import { Range } from '../../../common/core/range.js';
import { IEditorDecorationsCollection } from '../../../common/editorCommon.js';
import { TrackedRangeStickiness } from '../../../common/model.js';
import { ModelDecorationOptions } from '../../../common/model/textModel.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';

const inlineProgressDecoration = ModelDecorationOptions.register({
	description: 'inline-progress-widget',
	stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
	showIfCollapsed: true,
	after: {
		content: noBreakWhitespace,
		inlineClassName: 'inline-editor-progress-decoration',
		inlineClassNameAffectsLetterSpacing: true,
	}
});


class InlineProgressWidget extends Disposable implements IContentWidget {
	private static readonly baseId = 'editor.widget.inlineProgressWidget';

	allowEditorOverflow = false;
	suppressMouseDown = true;

	private domNode!: HTMLElement;

	constructor(
		private readonly typeId: string,
		private readonly editor: ICodeEditor,
		private readonly range: Range,
		title: string,
		private readonly delegate: InlineProgressDelegate,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(typeId=${typeId},editor=${editor},range=${range},title=${title},delegate=${delegate})`);

		this.create(title);

		this.editor.addContentWidget(this);
		this.editor.layoutContentWidget(this);
	}

	private create(title: string): void {
		this.domNode = dom.$('.inline-progress-widget');
		this.domNode.role = 'button';
		this.domNode.title = title;

		const iconElement = dom.$('span.icon');
		consoleObservableLogger.debug(`create(title=${title}): iconElement → ${iconElement}`);
		this.domNode.append(iconElement);

		iconElement.classList.add(...ThemeIcon.asClassNameArray(Codicon.loading), 'codicon-modifier-spin');

		const updateSize = () => {
			consoleObservableLogger.debug(`>>> Entering create(title=${title})`);
			const lineHeight = this.editor.getOption(EditorOption.lineHeight);
			consoleObservableLogger.debug('>>> Entering updateSize()');
			this.domNode.style.height = `${lineHeight}px`;
			consoleObservableLogger.debug(`<<< Exiting create(title=${title})`);
			this.domNode.style.width = `${Math.ceil(0.8 * lineHeight)}px`;
		};
		updateSize();

		this._register(this.editor.onDidChangeConfiguration(c => {
			if (c.hasChanged(EditorOption.fontSize) || c.hasChanged(EditorOption.lineHeight)) {
				updateSize();
			}
		}));

		this._register(dom.addDisposableListener(this.domNode, dom.EventType.CLICK, e => {
			this.delegate.cancel();
		}));
	}

	getId(): string {
		consoleObservableLogger.debug('>>> Entering getId()');
		consoleObservableLogger.debug('<<< Exiting getId()');
		return InlineProgressWidget.baseId + '.' + this.typeId;
	}

	getDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this.domNode;
	}

	getPosition(): IContentWidgetPosition | null {
		consoleObservableLogger.debug('>>> Entering getPosition()');
		consoleObservableLogger.debug('<<< Exiting getPosition()');
		return {
			position: { lineNumber: this.range.startLineNumber, column: this.range.startColumn },
			preference: [ContentWidgetPositionPreference.EXACT]
		};
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this.editor.removeContentWidget(this);
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

interface InlineProgressDelegate {
	cancel(): void;
}

export class InlineProgressManager extends Disposable {

	/** Delay before showing the progress widget */
	private readonly _showDelay = 500; // ms
	private readonly _showPromise = this._register(new MutableDisposable());

	private readonly _currentDecorations: IEditorDecorationsCollection;
	private readonly _currentWidget = this._register(new MutableDisposable<InlineProgressWidget>());

	private _operationIdPool = 0;
	private _currentOperation?: number;

	constructor(
		private readonly id: string,
		private readonly _editor: ICodeEditor,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},_editor=${_editor},_instantiationService=${_instantiationService})`);

		this._currentDecorations = _editor.createDecorationsCollection();
		consoleObservableLogger.debug(`<<< Exiting constructor(id=${id},_editor=${_editor},_instantiationService=${_instantiationService})`);
	}

	public override dispose(): void {
		super.dispose();
		this._currentDecorations.clear();
	}

	public async showWhile<R>(position: IPosition, title: string, promise: Promise<R>, delegate: InlineProgressDelegate, delayOverride?: number): Promise<R> {
		const operationId = this._operationIdPool++;
		this._currentOperation = operationId;

		consoleObservableLogger.debug(`showWhile(position=${position},title=${title},promise=${promise},delegate=${delegate},delayOverride=${delayOverride}): this._currentOperation → ${this._currentOperation}`);
		this.clear();

		this._showPromise.value = disposableTimeout(() => {
			consoleObservableLogger.debug(`>>> Entering showWhile(position=${position},title=${title},promise=${promise},delegate=${delegate},delayOverride=${delayOverride})`);
			const range = Range.fromPositions(position);
			const decorationIds = this._currentDecorations.set([{
				range: range,
				options: inlineProgressDecoration,
			}]);

			consoleObservableLogger.debug(`showWhile(position=${position},title=${title},promise=${promise},delegate=${delegate},delayOverride=${delayOverride}): range → ${range}`);
			if (decorationIds.length > 0) {
				this._currentWidget.value = this._instantiationService.createInstance(InlineProgressWidget, this.id, this._editor, range, title, delegate);
			consoleObservableLogger.debug(`<<< Exiting showWhile(position=${position},title=${title},promise=${promise},delegate=${delegate},delayOverride=${delayOverride})`);
			}
		}, delayOverride ?? this._showDelay);

		try {
			return await promise;
		} finally {
			if (this._currentOperation === operationId) {
				this.clear();
				this._currentOperation = undefined;
			}
		}
	}

	private clear() {
		consoleObservableLogger.debug('>>> Entering clear()');
		this._showPromise.clear();
		this._currentDecorations.clear();
		this._currentWidget.clear();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}
}
