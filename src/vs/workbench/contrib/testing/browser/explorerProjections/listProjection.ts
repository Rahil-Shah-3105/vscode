consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ObjectTree } from '../../../../../base/browser/ui/tree/objectTree.js';
import { Emitter } from '../../../../../base/common/event.js';
import { FuzzyScore } from '../../../../../base/common/filters.js';
import { Iterable } from '../../../../../base/common/iterator.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { flatTestItemDelimiter } from './display.js';
import { ITestTreeProjection, TestExplorerTreeElement, TestItemTreeElement, TestTreeErrorMessage, getChildrenForParent, testIdentityProvider } from './index.js';
import { ISerializedTestTreeCollapseState, isCollapsedInSerializedTestTree } from './testingViewState.js';
import { TestId } from '../../common/testId.js';
import { TestResultItemChangeReason } from '../../common/testResult.js';
import { ITestResultService } from '../../common/testResultService.js';
import { ITestService } from '../../common/testService.js';
import { ITestItemUpdate, InternalTestItem, TestDiffOpType, TestItemExpandState, TestResultState, TestsDiff, applyTestItemUpdate } from '../../common/testTypes.js';

/**
 * Test tree element element that groups be hierarchy.
 */
class ListTestItemElement extends TestItemTreeElement {
	private errorChild?: TestTreeErrorMessage;

	public descriptionParts: string[] = [];

	public override get description() {
		consoleObservableLogger.debug('>>> Entering description()');
		consoleObservableLogger.debug('<<< Exiting description()');
		return this.chain.map(c => c.item.label).join(flatTestItemDelimiter);
	}

	constructor(
		test: InternalTestItem,
		parent: null | ListTestItemElement,
		private readonly chain: InternalTestItem[],
	) {
		super({ ...test, item: { ...test.item } }, parent);
		consoleObservableLogger.debug(`>>> Entering constructor(test=${test},parent=${parent},chain=${chain})`);
		this.updateErrorVisibility();
	}

	public update(patch: ITestItemUpdate) {
		consoleObservableLogger.debug(`>>> Entering update(patch=${patch})`);
		applyTestItemUpdate(this.test, patch);
		this.updateErrorVisibility(patch);
		this.fireChange();
		consoleObservableLogger.debug(`<<< Exiting update(patch=${patch})`);
	}

	public fireChange() {
		consoleObservableLogger.debug('>>> Entering fireChange()');
		this.changeEmitter.fire();
		consoleObservableLogger.debug('<<< Exiting fireChange()');
	}

	private updateErrorVisibility(patch?: ITestItemUpdate) {
		consoleObservableLogger.debug(`>>> Entering updateErrorVisibility(patch=${patch})`);
		if (this.errorChild && (!this.test.item.error || patch?.item?.error)) {
			this.children.delete(this.errorChild);
			this.errorChild = undefined;
		}
		if (this.test.item.error && !this.errorChild) {
			consoleObservableLogger.debug(`updateErrorVisibility(patch=${patch}): this.errorChild → ${this.errorChild}`);
			this.errorChild = new TestTreeErrorMessage(this.test.item.error, this);
			this.children.add(this.errorChild);
		}
	}
}


/**
 * Projection that lists tests in their traditional tree view.
 */
export class ListProjection extends Disposable implements ITestTreeProjection {
	private readonly updateEmitter = this._register(new Emitter<void>());
	private readonly items = new Map<string, ListTestItemElement>();

	/**
	 * Gets root elements of the tree.
	 */
	private get rootsWithChildren(): Iterable<ListTestItemElement> {
		const rootsIt = Iterable.map(this.testService.collection.rootItems, r => this.items.get(r.item.extId));
		return Iterable.filter(rootsIt, (r): r is ListTestItemElement => !!r?.children.size);
	}

	/**
	 * @inheritdoc
	 */
	public readonly onUpdate = this.updateEmitter.event;

	constructor(
		public lastState: ISerializedTestTreeCollapseState,
		@ITestService private readonly testService: ITestService,
		@ITestResultService private readonly results: ITestResultService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(lastState=${lastState},testService=${testService},results=${results})`);
		this._register(testService.onDidProcessDiff((diff) => this.applyDiff(diff)));

		// when test results are cleared, recalculate all state
		this._register(results.onResultsChanged((evt) => {
			if (!('removed' in evt)) {
				return;
			}

			for (const inTree of this.items.values()) {
				// Simple logic here, because we know in this projection states
				// are never inherited.
				const lookup = this.results.getStateById(inTree.test.item.extId)?.[1];
				consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): lookup → ${lookup}`);
				inTree.duration = lookup?.ownDuration;
				inTree.state = lookup?.ownComputedState || TestResultState.Unset;
				consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): inTree.duration → ${inTree.duration}`);
				consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): inTree.state → ${inTree.state}`);
				inTree.fireChange();
			}
		}));

		// when test states change, reflect in the tree
		this._register(results.onTestChanged(ev => {
			if (ev.reason === TestResultItemChangeReason.NewMessage) {
				return; // no effect in the tree
			}

			let result = ev.item;
			consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): result → ${result}`);
			// if the state is unset, or the latest run is not making the change,
			// double check that it's valid. Retire calls might cause previous
			// emit a state change for a test run that's already long completed.
			if (result.ownComputedState === TestResultState.Unset || ev.result !== results.results[0]) {
				const fallback = results.getStateById(result.item.extId);
				consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): fallback → ${fallback}`);
				if (fallback) {
					result = fallback[1];
				}
			}

			const item = this.items.get(result.item.extId);
			consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): item → ${item}`);
			if (!item) {
				return;
			}

			item.retired = !!result.retired;
			consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): item.retired → ${item.retired}`);
			consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): item.state → ${item.state}`);
			consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): item.duration → ${item.duration}`);
			item.state = result.computedState;
			item.duration = result.ownDuration;
			item.fireChange();
		}));

		for (const test of testService.collection.all) {
			this.storeItem(test);
			consoleObservableLogger.debug(`<<< Exiting constructor(lastState=${lastState},testService=${testService},results=${results})`);
		}
	}

	/**
	 * @inheritdoc
	 */
	public getElementByTestId(testId: string): TestItemTreeElement | undefined {
		consoleObservableLogger.debug(`>>> Entering getElementByTestId(testId=${testId})`);
		consoleObservableLogger.debug(`<<< Exiting getElementByTestId(testId=${testId})`);
		return this.items.get(testId);
	}

	/**
	 * @inheritdoc
	 */
	private applyDiff(diff: TestsDiff) {
		consoleObservableLogger.debug(`>>> Entering applyDiff(diff=${diff})`);
		for (const op of diff) {
			switch (op.op) {
				case TestDiffOpType.Add: {
					this.storeItem(op.item);
					break;
				}

				case TestDiffOpType.Update: {
					this.items.get(op.item.extId)?.update(op.item);
					break;
				}

				case TestDiffOpType.Remove: {
					for (const [id, item] of this.items) {
						if (id === op.itemId || TestId.isChild(op.itemId, id)) {
							this.unstoreItem(item);
						}
					}
					break;
				}
			}
		}

		if (diff.length !== 0) {
			this.updateEmitter.fire();
			consoleObservableLogger.debug(`<<< Exiting applyDiff(diff=${diff})`);
		}
	}

	/**
	 * @inheritdoc
	 */
	public applyTo(tree: ObjectTree<TestExplorerTreeElement, FuzzyScore>) {
		consoleObservableLogger.debug(`>>> Entering applyTo(tree=${tree})`);
		// We don't bother doing a very specific update like we do in the TreeProjection.
		// It's a flat list, so chances are we need to render everything anyway.
		// Let the diffIdentityProvider handle that.
		tree.setChildren(null, getChildrenForParent(this.lastState, this.rootsWithChildren, null), {
			diffIdentityProvider: testIdentityProvider,
			diffDepth: Infinity
		});
		consoleObservableLogger.debug(`<<< Exiting applyTo(tree=${tree})`);
	}

	/**
	 * @inheritdoc
	 */
	public expandElement(element: TestItemTreeElement, depth: number): void {
		if (!(element instanceof ListTestItemElement)) {
			consoleObservableLogger.debug(`>>> Entering expandElement(element=${element},depth=${depth})`);
			consoleObservableLogger.debug(`<<< Exiting expandElement(element=${element},depth=${depth})`);
			return;
		}

		if (element.test.expand === TestItemExpandState.NotExpandable) {
			return;
		}

		this.testService.collection.expand(element.test.item.extId, depth);
	}

	private unstoreItem(treeElement: ListTestItemElement) {
		consoleObservableLogger.debug(`>>> Entering unstoreItem(treeElement=${treeElement})`);
		this.items.delete(treeElement.test.item.extId);
		treeElement.parent?.children.delete(treeElement);

		const parentId = TestId.fromString(treeElement.test.item.extId).parentId;
		consoleObservableLogger.debug(`unstoreItem(treeElement=${treeElement}): parentId → ${parentId}`);
		if (!parentId) {
			return;
		}

		// create the parent if it's now its own leaf
		for (const id of parentId.idsToRoot()) {
			const parentTest = this.testService.collection.getNodeById(id.toString());
			consoleObservableLogger.debug(`unstoreItem(treeElement=${treeElement}): parentTest → ${parentTest}`);
			if (parentTest) {
				if (parentTest.children.size === 0 && !this.items.has(id.toString())) {
					this._storeItem(parentId, parentTest);
				}
				consoleObservableLogger.debug(`<<< Exiting unstoreItem(treeElement=${treeElement})`);
				break;
			}
		}
	}

	private _storeItem(testId: TestId, item: InternalTestItem) {
		consoleObservableLogger.debug(`>>> Entering _storeItem(testId=${testId},item=${item})`);
		const displayedParent = testId.isRoot ? null : this.items.get(item.controllerId)!;
		const chain = [...testId.idsFromRoot()].slice(1, -1).map(id => this.testService.collection.getNodeById(id.toString())!);
		consoleObservableLogger.debug(`_storeItem(testId=${testId},item=${item}): displayedParent → ${displayedParent}`);
		consoleObservableLogger.debug(`_storeItem(testId=${testId},item=${item}): chain → ${chain}`);
		const treeElement = new ListTestItemElement(item, displayedParent, chain);
		displayedParent?.children.add(treeElement);
		consoleObservableLogger.debug(`_storeItem(testId=${testId},item=${item}): treeElement → ${treeElement}`);
		this.items.set(treeElement.test.item.extId, treeElement);

		if (treeElement.depth === 0 || isCollapsedInSerializedTestTree(this.lastState, treeElement.test.item.extId) === false) {
			this.expandElement(treeElement, Infinity);
		}

		const prevState = this.results.getStateById(treeElement.test.item.extId)?.[1];
		consoleObservableLogger.debug(`_storeItem(testId=${testId},item=${item}): prevState → ${prevState}`);
		if (prevState) {
			treeElement.retired = !!prevState.retired;
			consoleObservableLogger.debug(`_storeItem(testId=${testId},item=${item}): treeElement.retired → ${treeElement.retired}`);
			consoleObservableLogger.debug(`_storeItem(testId=${testId},item=${item}): treeElement.state → ${treeElement.state}`);
			consoleObservableLogger.debug(`_storeItem(testId=${testId},item=${item}): treeElement.duration → ${treeElement.duration}`);
			treeElement.state = prevState.computedState;
			treeElement.duration = prevState.ownDuration;
		}
	}

	private storeItem(item: InternalTestItem) {
		consoleObservableLogger.debug(`>>> Entering storeItem(item=${item})`);
		const testId = TestId.fromString(item.item.extId);

		consoleObservableLogger.debug(`storeItem(item=${item}): testId → ${testId}`);
		// Remove any non-root parent of this item which is no longer a leaf.
		for (const parentId of testId.idsToRoot()) {
			if (!parentId.isRoot) {
				const prevParent = this.items.get(parentId.toString());
				consoleObservableLogger.debug(`storeItem(item=${item}): prevParent → ${prevParent}`);
				if (prevParent) {
					this.unstoreItem(prevParent);
					break;
				}
			}
		}

		this._storeItem(testId, item);
		consoleObservableLogger.debug(`<<< Exiting storeItem(item=${item})`);
	}
}
