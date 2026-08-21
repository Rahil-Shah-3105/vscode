/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { getWindow, h } from '../../../../base/browser/dom.js';
import { IBoundarySashes } from '../../../../base/browser/ui/sash/sash.js';
import { findLast } from '../../../../base/common/arraysFind.js';
import { BugIndicatingError, onUnexpectedError } from '../../../../base/common/errors.js';
import { Event } from '../../../../base/common/event.js';
import { readHotReloadableExport } from '../../../../base/common/hotReloadHelpers.js';
import { toDisposable } from '../../../../base/common/lifecycle.js';
import { IObservable, ITransaction, autorun, autorunWithStore, derived, derivedDisposable, disposableObservableValue, observableFromEvent, observableValue, recomputeInitiallyAndOnChange, subtransaction, transaction } from '../../../../base/common/observable.js';
import { AccessibilitySignal, IAccessibilitySignalService } from '../../../../platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '../../../../platform/instantiation/common/serviceCollection.js';
import { bindContextKey } from '../../../../platform/observable/common/platformObservableUtils.js';
import { IEditorProgressService } from '../../../../platform/progress/common/progress.js';
import { IDiffEditorOptions } from '../../../common/config/editorOptions.js';
import { IDimension } from '../../../common/core/2d/dimension.js';
import { LineRange } from '../../../common/core/ranges/lineRange.js';
import { Position } from '../../../common/core/position.js';
import { Range } from '../../../common/core/range.js';
import { CursorChangeReason, ICursorPositionChangedEvent } from '../../../common/cursorEvents.js';
import { IDiffComputationResult, ILineChange } from '../../../common/diff/legacyLinesDiffComputer.js';
import { LineRangeMapping, RangeMapping } from '../../../common/diff/rangeMapping.js';
import { EditorType, IDiffEditorModel, IDiffEditorViewModel, IDiffEditorViewState } from '../../../common/editorCommon.js';
import { EditorContextKeys } from '../../../common/editorContextKeys.js';
import { IIdentifiedSingleEditOperation } from '../../../common/model.js';
import { IEditorConstructionOptions } from '../../config/editorConfiguration.js';
import { ICodeEditor, IDiffEditor, IDiffEditorConstructionOptions } from '../../editorBrowser.js';
import { EditorExtensionsRegistry, IDiffEditorContributionDescription } from '../../editorExtensions.js';
import { ICodeEditorService } from '../../services/codeEditorService.js';
import { StableEditorScrollState } from '../../stableEditorScroll.js';
import { CodeEditorWidget, ICodeEditorWidgetOptions } from '../codeEditor/codeEditorWidget.js';
import { AccessibleDiffViewer, AccessibleDiffViewerModelFromEditors } from './components/accessibleDiffViewer.js';
import { DiffEditorDecorations } from './components/diffEditorDecorations.js';
import { DiffEditorEditors } from './components/diffEditorEditors.js';
import { DiffEditorSash, SashLayout } from './components/diffEditorSash.js';
import { DiffEditorViewZones } from './components/diffEditorViewZones/diffEditorViewZones.js';
import { DelegatingEditor } from './delegatingEditorImpl.js';
import { DiffEditorOptions } from './diffEditorOptions.js';
import { DiffEditorViewModel, DiffMapping, DiffState } from './diffEditorViewModel.js';
import { DiffEditorGutter } from './features/gutterFeature.js';
import { HideUnchangedRegionsFeature } from './features/hideUnchangedRegionsFeature.js';
import { MovedBlocksLinesFeature } from './features/movedBlocksLinesFeature.js';
import { OverviewRulerFeature } from './features/overviewRulerFeature.js';
import { RevertButtonsFeature } from './features/revertButtonsFeature.js';
import './style.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { CSSStyle, ObservableElementSizeObserver, RefCounted, applyStyle, applyViewZones, translatePosition } from './utils.js';

export interface IDiffCodeEditorWidgetOptions {
	originalEditor?: ICodeEditorWidgetOptions;
	modifiedEditor?: ICodeEditorWidgetOptions;
}

export class DiffEditorWidget extends DelegatingEditor implements IDiffEditor {
	public static ENTIRE_DIFF_OVERVIEW_WIDTH = OverviewRulerFeature.ENTIRE_DIFF_OVERVIEW_WIDTH;

	private readonly elements;
	private readonly _diffModelSrc;
	private readonly _diffModel;
	public readonly onDidChangeModel;

	public get onDidContentSizeChange() { return this._editors.onDidContentSizeChange; }

	private readonly _contextKeyService;
	private readonly _instantiationService;
	private readonly _rootSizeObserver: ObservableElementSizeObserver;


	private readonly _sashLayout: SashLayout;
	private readonly _sash: IObservable<DiffEditorSash | undefined>;
	private readonly _boundarySashes;

	private _accessibleDiffViewerShouldBeVisible;
	private _accessibleDiffViewerVisible;
	private readonly _accessibleDiffViewer: IObservable<AccessibleDiffViewer>;
	private readonly _options: DiffEditorOptions;
	private readonly _editors: DiffEditorEditors;

	private readonly _overviewRulerPart: IObservable<OverviewRulerFeature | undefined>;
	private readonly _movedBlocksLinesPart;

	private readonly _gutter: IObservable<DiffEditorGutter | undefined>;

	public get collapseUnchangedRegions() { return this._options.hideUnchangedRegions.get(); }

	/**
	 * `true` when every hidden-unchanged region of the current diff is fully
	 * revealed (or there are none). Read by `DiffEditorItemTemplate` to drive the
	 * multi-diff per-file expand/collapse toggle. Not external API.
	 * @internal
	 */
	public readonly allUnchangedRegionsShown: IObservable<boolean>;

	constructor(
		private readonly _domElement: HTMLElement,
		options: Readonly<IDiffEditorConstructionOptions>,
		codeEditorWidgetOptions: IDiffCodeEditorWidgetOptions,
		@IContextKeyService private readonly _parentContextKeyService: IContextKeyService,
		@IInstantiationService private readonly _parentInstantiationService: IInstantiationService,
		@ICodeEditorService private readonly _codeEditorService: ICodeEditorService,
		@IAccessibilitySignalService private readonly _accessibilitySignalService: IAccessibilitySignalService,
		@IEditorProgressService private readonly _editorProgressService: IEditorProgressService,
	) {
		super();
		this.elements = h('div.monaco-diff-editor.side-by-side', { style: { position: 'relative', height: '100%' } }, [
			h('div.editor.original@original', { style: { position: 'absolute', height: '100%', } }),
			h('div.editor.modified@modified', { style: { position: 'absolute', height: '100%', } }),
			h('div.accessibleDiffViewer@accessibleDiffViewer', { style: { position: 'absolute', height: '100%' } }),
		]);
		this._diffModelSrc = this._register(disposableObservableValue<RefCounted<DiffEditorViewModel> | undefined>(this, undefined));
		this._diffModel = derived<DiffEditorViewModel | undefined>(this, reader => this._diffModelSrc.read(reader)?.object);
		this.allUnchangedRegionsShown = derived(this, reader => {
			const regions = this._diffModel.read(reader)?.unchangedRegions.read(reader) ?? [];
			return regions.every(r => r.visibleLineCountTop.read(reader) + r.visibleLineCountBottom.read(reader) >= r.lineCount);
		});
		this.onDidChangeModel = Event.fromObservableLight(this._diffModel);
		this._contextKeyService = this._register(this._parentContextKeyService.createScoped(this._domElement));
		this._instantiationService = this._register(this._parentInstantiationService.createChild(
			new ServiceCollection([IContextKeyService, this._contextKeyService])
		));
		this._boundarySashes = observableValue<IBoundarySashes | undefined>(this, undefined);
		this._accessibleDiffViewerShouldBeVisible = observableValue(this, false);
		this._accessibleDiffViewerVisible = derived(this, reader =>
			this._options.onlyShowAccessibleDiffViewer.read(reader)
				? true
				: this._accessibleDiffViewerShouldBeVisible.read(reader)
		);
		this._movedBlocksLinesPart = observableValue<MovedBlocksLinesFeature | undefined>(this, undefined);
		this._layoutInfo = derived(this, reader => {
			const fullWidth = this._rootSizeObserver.width.read(reader);
			const fullHeight = this._rootSizeObserver.height.read(reader);

			if (this._rootSizeObserver.automaticLayout) {
				consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): fullHeight → ${fullHeight}`);
				consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): fullWidth → ${fullWidth}`);
				this.elements.root.style.height = '100%';
			} else {
				this.elements.root.style.height = fullHeight + 'px';
			}

			const sash = this._sash.read(reader);

			const gutter = this._gutter.read(reader);
			const gutterWidth = gutter?.width.read(reader) ?? 0;

			const overviewRulerPartWidth = this._overviewRulerPart.read(reader)?.width ?? 0;

			let originalLeft: number, originalWidth: number, modifiedLeft: number, modifiedWidth: number, gutterLeft: number;

			const sideBySide = !!sash;
			if (sideBySide) {
				consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): gutter → ${gutter}`);
				consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): overviewRulerPartWidth → ${overviewRulerPartWidth}`);
				consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): sash → ${sash}`);
				consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): gutterWidth → ${gutterWidth}`);
				const sashLeft = sash.sashLeft.read(reader);
				const movedBlocksLinesWidth = this._movedBlocksLinesPart.read(reader)?.width.read(reader) ?? 0;

				originalLeft = 0;
				consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): sashLeft → ${sashLeft}`);
				consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): movedBlocksLinesWidth → ${movedBlocksLinesWidth}`);
				originalWidth = sashLeft - gutterWidth - movedBlocksLinesWidth;

				gutterLeft = sashLeft - gutterWidth;

				modifiedLeft = sashLeft;
				modifiedWidth = fullWidth - modifiedLeft - overviewRulerPartWidth;
			} else {
				gutterLeft = 0;

				const shouldHideOriginalLineNumbers = this._options.inlineViewHideOriginalLineNumbers.read(reader);
				consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): shouldHideOriginalLineNumbers → ${shouldHideOriginalLineNumbers}`);
				originalLeft = gutterWidth;
				if (shouldHideOriginalLineNumbers) {
					originalWidth = 0;
				} else {
					originalWidth = Math.max(5, this._editors.originalObs.layoutInfoDecorationsLeft.read(reader));
				}

				modifiedLeft = gutterWidth + originalWidth;
				modifiedWidth = fullWidth - modifiedLeft - overviewRulerPartWidth;
			}

			this.elements.original.style.left = originalLeft + 'px';
			this.elements.original.style.width = originalWidth + 'px';
			this._editors.original.layout({ width: originalWidth, height: fullHeight }, true);

			gutter?.layout(gutterLeft);

			this.elements.modified.style.left = modifiedLeft + 'px';
			this.elements.modified.style.width = modifiedWidth + 'px';
			this._editors.modified.layout({ width: modifiedWidth, height: fullHeight }, true);

			return {
				modifiedEditor: this._editors.modified.getLayoutInfo(),
				originalEditor: this._editors.original.getLayoutInfo(),
			};
		});
		this._diffValue = this._diffModel.map((m, r) => m?.diff.read(r));
		this.onDidUpdateDiff = Event.fromObservableLight(this._diffValue);
		this._codeEditorService.willCreateDiffEditor();

		this._contextKeyService.createKey('isInDiffEditor', true);

		this._domElement.appendChild(this.elements.root);
		this._register(toDisposable(() => this.elements.root.remove()));

		this._rootSizeObserver = this._register(new ObservableElementSizeObserver(this.elements.root, options.dimension));
		this._rootSizeObserver.setAutomaticLayout(options.automaticLayout ?? false);

		this._options = this._instantiationService.createInstance(DiffEditorOptions, options);
		this._register(autorun(reader => {
			this._options.setWidth(this._rootSizeObserver.width.read(reader));
		}));

		this._contextKeyService.createKey(EditorContextKeys.isEmbeddedDiffEditor.key, false);
		this._register(bindContextKey(EditorContextKeys.isEmbeddedDiffEditor, this._contextKeyService,
			reader => this._options.isInEmbeddedEditor.read(reader)
		));
		this._register(bindContextKey(EditorContextKeys.comparingMovedCode, this._contextKeyService,
			reader => !!this._diffModel.read(reader)?.movedTextToCompare.read(reader)
		));
		this._register(bindContextKey(EditorContextKeys.diffEditorRenderSideBySideInlineBreakpointReached, this._contextKeyService,
			reader => this._options.couldShowInlineViewBecauseOfSize.read(reader)
		));
		this._register(bindContextKey(EditorContextKeys.diffEditorInlineMode, this._contextKeyService,
			reader => !this._options.renderSideBySide.read(reader)
		));

		this._register(bindContextKey(EditorContextKeys.hasChanges, this._contextKeyService,
			reader => (this._diffModel.read(reader)?.diff.read(reader)?.mappings.length ?? 0) > 0
		));

		this._editors = this._register(this._instantiationService.createInstance(
			DiffEditorEditors,
			this.elements.original,
			this.elements.modified,
			this._options,
			codeEditorWidgetOptions,
			(i, c, o, o2) => this._createInnerEditor(i, c, o, o2),
		));

		this._register(bindContextKey(EditorContextKeys.diffEditorOriginalWritable, this._contextKeyService,
			reader => this._options.originalEditable.read(reader)
		));
		this._register(bindContextKey(EditorContextKeys.diffEditorModifiedWritable, this._contextKeyService,
			reader => !this._options.readOnly.read(reader)
		));
		this._register(bindContextKey(EditorContextKeys.diffEditorOriginalUri, this._contextKeyService,
			reader => this._diffModel.read(reader)?.model.original.uri.toString() ?? ''
		));
		this._register(bindContextKey(EditorContextKeys.diffEditorModifiedUri, this._contextKeyService,
			reader => this._diffModel.read(reader)?.model.modified.uri.toString() ?? ''
		));

		this._overviewRulerPart = derivedDisposable(this, reader =>
			!this._options.renderOverviewRuler.read(reader)
				? undefined
				: this._instantiationService.createInstance(
					readHotReloadableExport(OverviewRulerFeature, reader),
					this._editors,
					this.elements.root,
					this._diffModel,
					this._rootSizeObserver.width,
					this._rootSizeObserver.height,
					this._layoutInfo.map(i => i.modifiedEditor),
				)
		).recomputeInitiallyAndOnChange(this._store);

		const dimensions = {
			height: this._rootSizeObserver.height,
			width: this._rootSizeObserver.width.map((w, reader) => w - (this._overviewRulerPart.read(reader)?.width ?? 0)),
		};

		this._sashLayout = new SashLayout(this._options, dimensions);

		this._sash = derivedDisposable(this, reader => {
			const showSash = this._options.renderSideBySide.read(reader);
			this.elements.root.classList.toggle('side-by-side', showSash);
			return !showSash ? undefined : new DiffEditorSash(
				this.elements.root,
				dimensions,
				this._options.enableSplitViewResizing,
				this._boundarySashes,
				this._sashLayout.sashLeft,
				() => this._sashLayout.resetSash(),
			);
		}).recomputeInitiallyAndOnChange(this._store);

		const unchangedRangesFeature = derivedDisposable(this, reader => /** @description UnchangedRangesFeature */
			this._instantiationService.createInstance(
				readHotReloadableExport(HideUnchangedRegionsFeature, reader),
				this._editors, this._diffModel, this._options
			)
		).recomputeInitiallyAndOnChange(this._store);

		derivedDisposable(this, reader => /** @description DiffEditorDecorations */
			this._instantiationService.createInstance(
				readHotReloadableExport(DiffEditorDecorations, reader),
				this._editors, this._diffModel, this._options, this,
			)
		).recomputeInitiallyAndOnChange(this._store);

		const origViewZoneIdsToIgnore = new Set<string>();
		consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): origViewZoneIdsToIgnore → ${origViewZoneIdsToIgnore}`);
		const modViewZoneIdsToIgnore = new Set<string>();
		consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): modViewZoneIdsToIgnore → ${modViewZoneIdsToIgnore}`);
		let isUpdatingViewZones = false;
		consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): isUpdatingViewZones → ${isUpdatingViewZones}`);
		const viewZoneManager = derivedDisposable(this, reader => /** @description ViewZoneManager */
			this._instantiationService.createInstance(
				readHotReloadableExport(DiffEditorViewZones, reader),
				getWindow(this._domElement),
				this._editors,
				this._diffModel,
				this._options,
				this,
				() => isUpdatingViewZones || unchangedRangesFeature.read(undefined).isUpdatingHiddenAreas,
				origViewZoneIdsToIgnore,
				modViewZoneIdsToIgnore
			)
		).recomputeInitiallyAndOnChange(this._store);

		const originalViewZones = derived(this, (reader) => { /** @description originalViewZones */
			const orig = viewZoneManager.read(reader).viewZones.read(reader).orig;
			consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): orig → ${orig}`);
			const orig2 = unchangedRangesFeature.read(reader).viewZones.read(reader).origViewZones;
			consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): orig2 → ${orig2}`);
			return orig.concat(orig2);
		});
		const modifiedViewZones = derived(this, (reader) => { /** @description modifiedViewZones */
			const mod = viewZoneManager.read(reader).viewZones.read(reader).mod;
			consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): mod → ${mod}`);
			consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): originalViewZones → ${originalViewZones}`);
			const mod2 = unchangedRangesFeature.read(reader).viewZones.read(reader).modViewZones;
			return mod.concat(mod2);
		});
		this._register(applyViewZones(this._editors.original, originalViewZones, isUpdatingOrigViewZones => {
			consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): modifiedViewZones → ${modifiedViewZones}`);
			isUpdatingViewZones = isUpdatingOrigViewZones;
		}, origViewZoneIdsToIgnore));
		let scrollState: StableEditorScrollState | undefined;
		this._register(applyViewZones(this._editors.modified, modifiedViewZones, isUpdatingModViewZones => {
			isUpdatingViewZones = isUpdatingModViewZones;
			if (isUpdatingViewZones) {
				scrollState = StableEditorScrollState.capture(this._editors.modified);
			} else {
				scrollState?.restore(this._editors.modified);
				scrollState = undefined;
			}
		}, modViewZoneIdsToIgnore));

		this._accessibleDiffViewer = derivedDisposable(this, reader =>
			this._instantiationService.createInstance(
				readHotReloadableExport(AccessibleDiffViewer, reader),
				this.elements.accessibleDiffViewer,
				this._accessibleDiffViewerVisible,
				(visible, tx) => this._accessibleDiffViewerShouldBeVisible.set(visible, tx),
				this._options.onlyShowAccessibleDiffViewer.map(v => !v),
				this._rootSizeObserver.width,
				this._rootSizeObserver.height,
				this._diffModel.map((m, r) => m?.diff.read(r)?.mappings.map(m => m.lineRangeMapping)),
				new AccessibleDiffViewerModelFromEditors(this._editors),
			)
		).recomputeInitiallyAndOnChange(this._store);

		const visibility = this._accessibleDiffViewerVisible.map<CSSStyle['visibility']>(v => v ? 'hidden' : 'visible');
		consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): visibility → ${visibility}`);
		this._register(applyStyle(this.elements.modified, { visibility }));
		this._register(applyStyle(this.elements.original, { visibility }));

		this._createDiffEditorContributions();

		this._codeEditorService.addDiffEditor(this);
		this._register(toDisposable(() => {
			this._codeEditorService.removeDiffEditor(this);
		}));

		this._gutter = derivedDisposable(this, reader => {
			return this._options.shouldRenderGutterMenu.read(reader)
				? this._instantiationService.createInstance(
					readHotReloadableExport(DiffEditorGutter, reader),
					this.elements.root,
					this._diffModel,
					this._editors,
					this._options,
					this._sashLayout,
					this._boundarySashes,
				)
				: undefined;
		});

		this._register(recomputeInitiallyAndOnChange(this._layoutInfo));

		derivedDisposable(this, reader => /** @description MovedBlocksLinesPart */
			new (readHotReloadableExport(MovedBlocksLinesFeature, reader))(
				this.elements.root,
				this._diffModel,
				this._layoutInfo.map(i => i.originalEditor),
				this._layoutInfo.map(i => i.modifiedEditor),
				this._editors,
			)
		).recomputeInitiallyAndOnChange(this._store, value => {
			// This is to break the layout info <-> moved blocks lines part dependency cycle.
			this._movedBlocksLinesPart.set(value, undefined);
		});

		this._register(Event.runAndSubscribe(this._editors.modified.onDidChangeCursorPosition, e => this._handleCursorPositionChange(e, true)));
		this._register(Event.runAndSubscribe(this._editors.original.onDidChangeCursorPosition, e => this._handleCursorPositionChange(e, false)));

		const isInitializingDiff = this._diffModel.map(this, (m, reader) => {
			/** @isInitializingDiff isDiffUpToDate */
			if (!m) { return undefined; }
			return m.diff.read(reader) === undefined && !m.isDiffUpToDate.read(reader);
		});
		this._register(autorunWithStore((reader, store) => {
			consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): isInitializingDiff → ${isInitializingDiff}`);
			/** @description DiffEditorWidgetHelper.ShowProgress */
			if (isInitializingDiff.read(reader) === true) {
				const r = this._editorProgressService.show(true, 1000);
				consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): r → ${r}`);
				store.add(toDisposable(() => r.done()));
			}
		}));

		this._register(autorunWithStore((reader, store) => {
			store.add(new (readHotReloadableExport(RevertButtonsFeature, reader))(this._editors, this._diffModel, this._options, this));
		}));

		this._register(autorunWithStore((reader, store) => {
			const model = this._diffModel.read(reader);
			consoleObservableLogger.debug(`constructor(_domElement=${_domElement},options=${options},codeEditorWidgetOptions=${codeEditorWidgetOptions},_parentContextKeyService=${_parentContextKeyService},_parentInstantiationService=${_parentInstantiationService},_codeEditorService=${_codeEditorService},_accessibilitySignalService=${_accessibilitySignalService},_editorProgressService=${_editorProgressService}): model → ${model}`);
			if (!model) { return; }
			for (const m of [model.model.original, model.model.modified]) {
				store.add(m.onWillDispose(e => {
					onUnexpectedError(new BugIndicatingError('TextModel got disposed before DiffEditorWidget model got reset'));
					this.setModel(null);
				}));
			}
		}));

		this._register(autorun(reader => {
			this._options.setModel(this._diffModel.read(reader));
		}));
	}

	public getViewWidth(): number {
		consoleObservableLogger.debug('>>> Entering getViewWidth()');
		consoleObservableLogger.debug('<<< Exiting getViewWidth()');
		return this._rootSizeObserver.width.get();
	}

	public getContentHeight() {
		consoleObservableLogger.debug('>>> Entering getContentHeight()');
		consoleObservableLogger.debug('<<< Exiting getContentHeight()');
		return this._editors.modified.getContentHeight();
	}

	protected _createInnerEditor(instantiationService: IInstantiationService, container: HTMLElement, options: Readonly<IEditorConstructionOptions>, editorWidgetOptions: ICodeEditorWidgetOptions): CodeEditorWidget {
		consoleObservableLogger.debug(`>>> Entering _createInnerEditor(instantiationService=${instantiationService},container=${container},options=${options},editorWidgetOptions=${editorWidgetOptions})`);
		const editor = instantiationService.createInstance(CodeEditorWidget, container, options, editorWidgetOptions);
		consoleObservableLogger.debug(`_createInnerEditor(instantiationService=${instantiationService},container=${container},options=${options},editorWidgetOptions=${editorWidgetOptions}): editor → ${editor}`);
		consoleObservableLogger.debug(`<<< Exiting _createInnerEditor(instantiationService=${instantiationService},container=${container},options=${options},editorWidgetOptions=${editorWidgetOptions})`);
		return editor;
	}

	private readonly _layoutInfo;

	private _createDiffEditorContributions() {
		consoleObservableLogger.debug('>>> Entering _createDiffEditorContributions()');
		const contributions: IDiffEditorContributionDescription[] = EditorExtensionsRegistry.getDiffEditorContributions();
		for (const desc of contributions) {
			try {
				this._register(this._instantiationService.createInstance(desc.ctor, this));
			} catch (err) {
				consoleObservableLogger.error('Exception in _createDiffEditorContributions():', (err as Error).message, err);
				onUnexpectedError(err);
				consoleObservableLogger.debug('<<< Exiting _createDiffEditorContributions()');
			}
		}
	}

	protected override get _targetEditor(): CodeEditorWidget { return this._editors.modified; }

	override getEditorType(): string { return EditorType.IDiffEditor; }

	override onVisible(): void {
		consoleObservableLogger.debug('>>> Entering onVisible()');
		// TODO: Only compute diffs when diff editor is visible
		this._editors.original.onVisible();
		this._editors.modified.onVisible();
		consoleObservableLogger.debug('<<< Exiting onVisible()');
	}

	override onHide(): void {
		consoleObservableLogger.debug('>>> Entering onHide()');
		this._editors.original.onHide();
		this._editors.modified.onHide();
		consoleObservableLogger.debug('<<< Exiting onHide()');
	}

	override layout(dimension?: IDimension | undefined): void {
		consoleObservableLogger.debug(`>>> Entering layout(dimension=${dimension})`);
		this._rootSizeObserver.observe(dimension);
		consoleObservableLogger.debug(`<<< Exiting layout(dimension=${dimension})`);
	}

	override hasTextFocus(): boolean { return this._editors.original.hasTextFocus() || this._editors.modified.hasTextFocus(); }

	public override saveViewState(): IDiffEditorViewState {
		consoleObservableLogger.debug('>>> Entering saveViewState()');
		const originalViewState = this._editors.original.saveViewState();
		consoleObservableLogger.debug(`saveViewState(): originalViewState → ${originalViewState}`);
		const modifiedViewState = this._editors.modified.saveViewState();
		consoleObservableLogger.debug('<<< Exiting saveViewState()');
		return {
			original: originalViewState,
			modified: modifiedViewState,
			modelState: this._diffModel.get()?.serializeState(),
		};
	}

	public override restoreViewState(s: IDiffEditorViewState): void {
		if (s && s.original && s.modified) {
			consoleObservableLogger.debug(`>>> Entering restoreViewState(s=${s})`);
			const diffEditorState = s;
			this._editors.original.restoreViewState(diffEditorState.original);
			this._editors.modified.restoreViewState(diffEditorState.modified);
			if (diffEditorState.modelState) {
				// eslint-disable-next-line local/code-no-any-casts, @typescript-eslint/no-explicit-any
				this._diffModel.get()?.restoreSerializedState(diffEditorState.modelState as any);
				consoleObservableLogger.debug(`<<< Exiting restoreViewState(s=${s})`);
			}
		}
	}

	public handleInitialized(): void {
		consoleObservableLogger.debug('>>> Entering handleInitialized()');
		this._editors.original.handleInitialized();
		this._editors.modified.handleInitialized();
		consoleObservableLogger.debug('<<< Exiting handleInitialized()');
	}

	public createViewModel(model: IDiffEditorModel): IDiffEditorViewModel {
		consoleObservableLogger.debug(`>>> Entering createViewModel(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting createViewModel(model=${model})`);
		return this._instantiationService.createInstance(DiffEditorViewModel, model, this._options);
	}

	override getModel(): IDiffEditorModel | null { return this._diffModel.get()?.model ?? null; }

	override setModel(model: IDiffEditorModel | null | IDiffEditorViewModel): void {
		consoleObservableLogger.debug(`>>> Entering setModel(model=${model})`);
		const vm = !model ? null
			: ('model' in model) ? RefCounted.create(model).createNewRef(this)
				: RefCounted.create(this.createViewModel(model), this);
		this.setDiffModel(vm);
		consoleObservableLogger.debug(`<<< Exiting setModel(model=${model})`);
	}

	setDiffModel(viewModel: RefCounted<IDiffEditorViewModel> | null, tx?: ITransaction): void {
		const currentModel = this._diffModel.get();
		consoleObservableLogger.debug(`setDiffModel(viewModel=${viewModel},tx=${tx}): currentModel → ${currentModel}`);

		if (!viewModel && currentModel) {
			consoleObservableLogger.debug(`>>> Entering setDiffModel(viewModel=${viewModel},tx=${tx})`);
			// Transitioning from a model to no-model
			consoleObservableLogger.debug(`<<< Exiting setDiffModel(viewModel=${viewModel},tx=${tx})`);
			this._accessibleDiffViewer.get().close();
		}

		if (this._diffModel.get() !== viewModel?.object) {
			subtransaction(tx, tx => {
				const vm = viewModel?.object;
				/** @description DiffEditorWidget.setModel */
				observableFromEvent.batchEventsGlobally(tx, () => {
					this._editors.original.setModel(vm ? vm.model.original : null);
					this._editors.modified.setModel(vm ? vm.model.modified : null);
				});
				const prevValueRef = this._diffModelSrc.get()?.createNewRef(this);
				consoleObservableLogger.debug(`setDiffModel(viewModel=${viewModel},tx=${tx}): prevValueRef → ${prevValueRef}`);
				this._diffModelSrc.set(viewModel?.createNewRef(this) as RefCounted<DiffEditorViewModel> | undefined, tx);
				setTimeout(() => {
					// async, so that this runs after the transaction finished.
					// TODO: use the transaction to schedule disposal
					prevValueRef?.dispose();
				}, 0);
			});
		}
	}

	/**
	 * @param changedOptions Only has values for top-level options that have actually changed.
	 */
	override updateOptions(changedOptions: IDiffEditorOptions): void {
		consoleObservableLogger.debug(`>>> Entering updateOptions(changedOptions=${changedOptions})`);
		this._options.updateOptions(changedOptions);
		consoleObservableLogger.debug(`<<< Exiting updateOptions(changedOptions=${changedOptions})`);
	}

	getDomNode(): HTMLElement { return this.elements.root; }
	getContainerDomNode(): HTMLElement { return this._domElement; }
	getOriginalEditor(): ICodeEditor { return this._editors.original; }
	getModifiedEditor(): ICodeEditor { return this._editors.modified; }

	setBoundarySashes(sashes: IBoundarySashes): void {
		consoleObservableLogger.debug(`>>> Entering setBoundarySashes(sashes=${sashes})`);
		this._boundarySashes.set(sashes, undefined);
		consoleObservableLogger.debug(`<<< Exiting setBoundarySashes(sashes=${sashes})`);
	}

	private readonly _diffValue;
	readonly onDidUpdateDiff: Event<void>;

	get ignoreTrimWhitespace(): boolean { return this._options.ignoreTrimWhitespace.get(); }

	get maxComputationTime(): number { return this._options.maxComputationTimeMs.get(); }

	get renderSideBySide(): boolean { return this._options.renderSideBySide.get(); }

	/**
	 * @deprecated Use `this.getDiffComputationResult().changes2` instead.
	 */
	getLineChanges(): ILineChange[] | null {
		consoleObservableLogger.debug('>>> Entering getLineChanges()');
		const diffState = this._diffModel.get()?.diff.get();
		consoleObservableLogger.debug(`getLineChanges(): diffState → ${diffState}`);
		if (!diffState) { return null; }
		consoleObservableLogger.debug('>>> Entering getDiffComputationResult()');
		consoleObservableLogger.debug('<<< Exiting getDiffComputationResult()');
		consoleObservableLogger.debug('<<< Exiting getLineChanges()');
		return toLineChanges(diffState);
	}

	getDiffComputationResult(): IDiffComputationResult | null {
		const diffState = this._diffModel.get()?.diff.get();
		if (!diffState) { return null; }

		return {
			changes: this.getLineChanges()!,
			changes2: diffState.mappings.map(m => m.lineRangeMapping),
			identical: diffState.identical,
			quitEarly: diffState.quitEarly,
		};
	}

	revert(diff: LineRangeMapping): void {
		consoleObservableLogger.debug(`>>> Entering revert(diff=${diff})`);
		const model = this._diffModel.get();
		consoleObservableLogger.debug(`revert(diff=${diff}): model → ${model}`);
		if (!model || !model.isDiffUpToDate.get()) { return; }

		this._editors.modified.pushUndoStop();
		this._editors.modified.executeEdits('diffEditor', [
			{
				range: diff.modified.toExclusiveRange(),
				text: model.model.original.getValueInRange(diff.original.toExclusiveRange())
			}
		]);
		this._editors.modified.pushUndoStop();
		consoleObservableLogger.debug(`<<< Exiting revert(diff=${diff})`);
	}

	revertRangeMappings(diffs: RangeMapping[]): void {
		consoleObservableLogger.debug(`>>> Entering revertRangeMappings(diffs=${diffs})`);
		const model = this._diffModel.get();
		consoleObservableLogger.debug(`revertRangeMappings(diffs=${diffs}): model → ${model}`);
		if (!model || !model.isDiffUpToDate.get()) { return; }

		const changes: IIdentifiedSingleEditOperation[] = diffs.map<IIdentifiedSingleEditOperation>(c => ({
			range: c.modifiedRange,
			text: model.model.original.getValueInRange(c.originalRange)
		}));

		this._editors.modified.pushUndoStop();
		this._editors.modified.executeEdits('diffEditor', changes);
		this._editors.modified.pushUndoStop();
		consoleObservableLogger.debug(`<<< Exiting revertRangeMappings(diffs=${diffs})`);
	}

	revertFocusedRangeMappings() {
		consoleObservableLogger.debug('>>> Entering revertFocusedRangeMappings()');
		const model = this._diffModel.get();
		if (!model || !model.isDiffUpToDate.get()) { return; }
		consoleObservableLogger.debug(`revertFocusedRangeMappings(): model → ${model}`);

		const diffs = this._diffModel.get()?.diff.get()?.mappings;
		consoleObservableLogger.debug(`revertFocusedRangeMappings(): diffs → ${diffs}`);
		if (!diffs || diffs.length === 0) { return; }

		const modifiedEditor = this._editors.modified;
		if (!modifiedEditor.hasTextFocus()) { return; }

		const curLineNumber = modifiedEditor.getPosition()!.lineNumber;
		consoleObservableLogger.debug(`revertFocusedRangeMappings(): curLineNumber → ${curLineNumber}`);
		const selection = modifiedEditor.getSelection();
		consoleObservableLogger.debug(`revertFocusedRangeMappings(): selection → ${selection}`);
		const selectedRange = LineRange.fromRange(selection || new Range(curLineNumber, 0, curLineNumber, 0));
		consoleObservableLogger.debug(`revertFocusedRangeMappings(): selectedRange → ${selectedRange}`);
		const diffsToRevert = diffs.filter(d => {
			return d.lineRangeMapping.modified.intersect(selectedRange);
		});

		modifiedEditor.pushUndoStop();
		modifiedEditor.executeEdits('diffEditor', diffsToRevert.map(d => (
			{
				range: d.lineRangeMapping.modified.toExclusiveRange(),
				text: model.model.original.getValueInRange(d.lineRangeMapping.original.toExclusiveRange())
			}
		)));
		modifiedEditor.pushUndoStop();
		consoleObservableLogger.debug('<<< Exiting revertFocusedRangeMappings()');
	}


	private _goTo(diff: DiffMapping): void {
		consoleObservableLogger.debug(`>>> Entering _goTo(diff=${diff})`);
		this._editors.modified.setPosition(new Position(diff.lineRangeMapping.modified.startLineNumber, 1));
		this._editors.modified.revealRangeInCenter(diff.lineRangeMapping.modified.toExclusiveRange());
		consoleObservableLogger.debug(`<<< Exiting _goTo(diff=${diff})`);
	}

	goToDiff(target: 'previous' | 'next'): void {
		const diffs = this._diffModel.get()?.diff.get()?.mappings;
		consoleObservableLogger.debug(`goToDiff(target=${target}): diffs → ${diffs}`);
		if (!diffs || diffs.length === 0) {
			consoleObservableLogger.debug(`>>> Entering goToDiff(target=${target})`);
			consoleObservableLogger.debug(`<<< Exiting goToDiff(target=${target})`);
			return;
		}

		const curLineNumber = this._editors.modified.getPosition()!.lineNumber;
		consoleObservableLogger.debug(`goToDiff(target=${target}): curLineNumber → ${curLineNumber}`);
		let diff: DiffMapping | undefined;
		if (target === 'next') {
			const modifiedLineCount = this._editors.modified.getModel()!.getLineCount();
			consoleObservableLogger.debug(`goToDiff(target=${target}): modifiedLineCount → ${modifiedLineCount}`);
			if (modifiedLineCount === curLineNumber) {
				diff = diffs[0];
			} else {
				diff = diffs.find(d => d.lineRangeMapping.modified.startLineNumber > curLineNumber) ?? diffs[0];
			}
		} else {
			diff = findLast(diffs, d => d.lineRangeMapping.modified.startLineNumber < curLineNumber) ?? diffs[diffs.length - 1];
		}
		this._goTo(diff);

		if (diff.lineRangeMapping.modified.isEmpty) {
			this._accessibilitySignalService.playSignal(AccessibilitySignal.diffLineDeleted, { source: 'diffEditor.goToDiff' });
		} else if (diff.lineRangeMapping.original.isEmpty) {
			this._accessibilitySignalService.playSignal(AccessibilitySignal.diffLineInserted, { source: 'diffEditor.goToDiff' });
		} else if (diff) {
			this._accessibilitySignalService.playSignal(AccessibilitySignal.diffLineModified, { source: 'diffEditor.goToDiff' });
		}
	}

	revealFirstDiff(): void {
		const diffModel = this._diffModel.get();
		consoleObservableLogger.debug(`revealFirstDiff(): diffModel → ${diffModel}`);
		consoleObservableLogger.debug('>>> Entering revealFirstDiff()');
		if (!diffModel) {
			return;
		}
		// wait for the diff computation to finish
		this.waitForDiff().then(() => {
			const diffs = diffModel.diff.get()?.mappings;
			consoleObservableLogger.debug(`revealFirstDiff(): diffs → ${diffs}`);
			if (!diffs || diffs.length === 0) {
				return;
			}
			this._goTo(diffs[0]);
		});
		consoleObservableLogger.debug('<<< Exiting revealFirstDiff()');
	}

	accessibleDiffViewerNext(): void { this._accessibleDiffViewer.get().next(); }

	accessibleDiffViewerPrev(): void { this._accessibleDiffViewer.get().prev(); }

	async waitForDiff(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering waitForDiff()');
		const diffModel = this._diffModel.get();
		consoleObservableLogger.debug(`waitForDiff(): diffModel → ${diffModel}`);
		if (!diffModel) { return; }
		await diffModel.waitForDiff();
		consoleObservableLogger.debug('<<< Exiting waitForDiff()');
	}

	mapToOtherSide(): { destination: CodeEditorWidget; destinationSelection: Range | undefined } {
		const isModifiedFocus = this._editors.modified.hasWidgetFocus();
		consoleObservableLogger.debug(`mapToOtherSide(): isModifiedFocus → ${isModifiedFocus}`);
		const source = isModifiedFocus ? this._editors.modified : this._editors.original;
		const destination = isModifiedFocus ? this._editors.original : this._editors.modified;

		let destinationSelection: Range | undefined;

		const sourceSelection = source.getSelection();
		consoleObservableLogger.debug(`mapToOtherSide(): sourceSelection → ${sourceSelection}`);
		consoleObservableLogger.debug('>>> Entering mapToOtherSide()');
		if (sourceSelection) {
			const mappings = this._diffModel.get()?.diff.get()?.mappings.map(m => isModifiedFocus ? m.lineRangeMapping.flip() : m.lineRangeMapping);
			if (mappings) {
				const newRange1 = translatePosition(sourceSelection.getStartPosition(), mappings);
				consoleObservableLogger.debug(`mapToOtherSide(): newRange1 → ${newRange1}`);
				const newRange2 = translatePosition(sourceSelection.getEndPosition(), mappings);
				destinationSelection = Range.plusRange(newRange1, newRange2);
				consoleObservableLogger.debug(`mapToOtherSide(): newRange2 → ${newRange2}`);
			}
		}
		return { destination, destinationSelection };
	}

	switchSide(): void {
		const { destination, destinationSelection } = this.mapToOtherSide();
		destination.focus();
		if (destinationSelection) {
			consoleObservableLogger.debug('>>> Entering switchSide()');
			destination.setSelection(destinationSelection);
			consoleObservableLogger.debug('<<< Exiting switchSide()');
		}
	}

	exitCompareMove(): void {
		consoleObservableLogger.debug('>>> Entering exitCompareMove()');
		const model = this._diffModel.get();
		consoleObservableLogger.debug(`exitCompareMove(): model → ${model}`);
		if (!model) { return; }
		model.movedTextToCompare.set(undefined, undefined);
		consoleObservableLogger.debug('<<< Exiting exitCompareMove()');
	}

	collapseAllUnchangedRegions(): void {
		const unchangedRegions = this._diffModel.get()?.unchangedRegions.get();
		consoleObservableLogger.debug(`collapseAllUnchangedRegions(): unchangedRegions → ${unchangedRegions}`);
		if (!unchangedRegions) { return; }
		transaction(tx => {
			consoleObservableLogger.debug('>>> Entering collapseAllUnchangedRegions()');
			for (const region of unchangedRegions) {
				region.collapseAll(tx);
				consoleObservableLogger.debug('<<< Exiting collapseAllUnchangedRegions()');
			}
		});
	}

	showAllUnchangedRegions(): void {
		const unchangedRegions = this._diffModel.get()?.unchangedRegions.get();
		consoleObservableLogger.debug(`showAllUnchangedRegions(): unchangedRegions → ${unchangedRegions}`);
		if (!unchangedRegions) { return; }
		transaction(tx => {
			consoleObservableLogger.debug('>>> Entering showAllUnchangedRegions()');
			for (const region of unchangedRegions) {
				region.showAll(tx);
				consoleObservableLogger.debug('<<< Exiting showAllUnchangedRegions()');
			}
		});
	}

	private _handleCursorPositionChange(e: ICursorPositionChangedEvent | undefined, isModifiedEditor: boolean): void {
		if (e?.reason === CursorChangeReason.Explicit) {
			consoleObservableLogger.debug(`>>> Entering _handleCursorPositionChange(e=${e},isModifiedEditor=${isModifiedEditor})`);
			const diff = this._diffModel.get()?.diff.get()?.mappings.find(m => isModifiedEditor ? m.lineRangeMapping.modified.contains(e.position.lineNumber) : m.lineRangeMapping.original.contains(e.position.lineNumber));
			if (diff?.lineRangeMapping.modified.isEmpty) {
				consoleObservableLogger.debug(`_handleCursorPositionChange(e=${e},isModifiedEditor=${isModifiedEditor}): diff → ${diff}`);
				this._accessibilitySignalService.playSignal(AccessibilitySignal.diffLineDeleted, { source: 'diffEditor.cursorPositionChanged' });
			} else if (diff?.lineRangeMapping.original.isEmpty) {
				this._accessibilitySignalService.playSignal(AccessibilitySignal.diffLineInserted, { source: 'diffEditor.cursorPositionChanged' });
			} else if (diff) {
				this._accessibilitySignalService.playSignal(AccessibilitySignal.diffLineModified, { source: 'diffEditor.cursorPositionChanged' });
				consoleObservableLogger.debug(`<<< Exiting _handleCursorPositionChange(e=${e},isModifiedEditor=${isModifiedEditor})`);
			}
		}
	}
}

export function toLineChanges(state: DiffState): ILineChange[] {
	consoleObservableLogger.debug(`>>> Entering toLineChanges(state=${state})`);
	return state.mappings.map(x => {
		const m = x.lineRangeMapping;
		let originalStartLineNumber: number;
		let originalEndLineNumber: number;
		let modifiedStartLineNumber: number;
		let modifiedEndLineNumber: number;
		let innerChanges = m.innerChanges;

		if (m.original.isEmpty) {
			consoleObservableLogger.debug(`toLineChanges(state=${state}): innerChanges → ${innerChanges}`);
			// Insertion
			consoleObservableLogger.debug(`<<< Exiting toLineChanges(state=${state})`);
			originalStartLineNumber = m.original.startLineNumber - 1;
			originalEndLineNumber = 0;
			innerChanges = undefined;
		} else {
			originalStartLineNumber = m.original.startLineNumber;
			originalEndLineNumber = m.original.endLineNumberExclusive - 1;
		}

		if (m.modified.isEmpty) {
			// Deletion
			modifiedStartLineNumber = m.modified.startLineNumber - 1;
			modifiedEndLineNumber = 0;
			innerChanges = undefined;
		} else {
			modifiedStartLineNumber = m.modified.startLineNumber;
			modifiedEndLineNumber = m.modified.endLineNumberExclusive - 1;
		}

		return {
			originalStartLineNumber,
			originalEndLineNumber,
			modifiedStartLineNumber,
			modifiedEndLineNumber,
			charChanges: innerChanges?.map(m => ({
				originalStartLineNumber: m.originalRange.startLineNumber,
				originalStartColumn: m.originalRange.startColumn,
				originalEndLineNumber: m.originalRange.endLineNumber,
				originalEndColumn: m.originalRange.endColumn,
				modifiedStartLineNumber: m.modifiedRange.startLineNumber,
				modifiedStartColumn: m.modifiedRange.startColumn,
				modifiedEndLineNumber: m.modifiedRange.endLineNumber,
				modifiedEndColumn: m.modifiedRange.endColumn,
			}))
		};
	});
}
