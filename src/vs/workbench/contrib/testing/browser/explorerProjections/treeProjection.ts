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
import { ITestTreeProjection, TestExplorerTreeElement, TestItemTreeElement, TestTreeErrorMessage, getChildrenForParent, testIdentityProvider } from './index.js';
import { ISerializedTestTreeCollapseState, isCollapsedInSerializedTestTree } from './testingViewState.js';
import { IComputedStateAndDurationAccessor, refreshComputedState } from '../../common/getComputedState.js';
import { TestId } from '../../common/testId.js';
import { TestResultItemChangeReason } from '../../common/testResult.js';
import { ITestResultService } from '../../common/testResultService.js';
import { ITestService } from '../../common/testService.js';
import { ITestItemUpdate, InternalTestItem, TestDiffOpType, TestItemExpandState, TestResultState, TestsDiff, applyTestItemUpdate } from '../../common/testTypes.js';

const computedStateAccessor: IComputedStateAndDurationAccessor<TreeTestItemElement> = {
	getOwnState: i => i instanceof TestItemTreeElement ? i.ownState : TestResultState.Unset,
	getCurrentComputedState: i => i.state,
	setComputedState: (i, s) => i.state = s,

	getCurrentComputedDuration: i => i.duration,
	getOwnDuration: i => i instanceof TestItemTreeElement ? i.ownDuration : undefined,
	setComputedDuration: (i, d) => i.duration = d,

	getChildren: i => Iterable.filter(
		i.children.values(),
		(t): t is TreeTestItemElement => t instanceof TreeTestItemElement,
	),
	*getParents(i) {
		for (let parent = i.parent; parent; parent = parent.parent) {
			yield parent as TreeTestItemElement;
			consoleObservableLogger.debug(`<<< Exiting getParents(i=${i})`);
		}
	},
};

/**
 * Test tree element element that groups be hierarchy.
 */
class TreeTestItemElement extends TestItemTreeElement {
	/**
	 * Own, non-computed state.
	 * @internal
	 */
	public ownState = TestResultState.Unset;

	/**
	 * Own, non-computed duration.
	 * @internal
	 */
	public ownDuration: number | undefined;

	public override get description() {
		consoleObservableLogger.debug('>>> Entering description()');
		consoleObservableLogger.debug('<<< Exiting description()');
		return this.test.item.description;
	}

	private errorChild?: TestTreeErrorMessage;

	constructor(
		test: InternalTestItem,
		parent: null | TreeTestItemElement,
		protected readonly addedOrRemoved: (n: TestItemTreeElement) => void,
	) {
		super({ ...test, item: { ...test.item } }, parent);
		consoleObservableLogger.debug(`>>> Entering constructor(test=${test},parent=${parent},addedOrRemoved=${addedOrRemoved})`);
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
			this.addedOrRemoved(this);
			this.children.delete(this.errorChild);
			this.errorChild = undefined;
		}
		if (this.test.item.error && !this.errorChild) {
			consoleObservableLogger.debug(`updateErrorVisibility(patch=${patch}): this.errorChild → ${this.errorChild}`);
			this.errorChild = new TestTreeErrorMessage(this.test.item.error, this);
			this.children.add(this.errorChild);
			this.addedOrRemoved(this);
			consoleObservableLogger.debug(`<<< Exiting updateErrorVisibility(patch=${patch})`);
		}
	}
}

/**
 * Projection that lists tests in their traditional tree view.
 */
export class TreeProjection extends Disposable implements ITestTreeProjection {
	private readonly updateEmitter = this._register(new Emitter<void>());

	private readonly changedParents = new Set<TestItemTreeElement | null>();
	private readonly resortedParents = new Set<TestItemTreeElement | null>();

	private readonly items = new Map<string, TreeTestItemElement>();

	/**
	 * Gets root elements of the tree.
	 */
	private get rootsWithChildren(): Iterable<TreeTestItemElement> {
		const rootsIt = Iterable.map(this.testService.collection.rootItems, r => this.items.get(r.item.extId));
		return Iterable.filter(rootsIt, (r): r is TreeTestItemElement => !!r?.children.size);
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

			for (const inTree of [...this.items.values()].sort((a, b) => b.depth - a.depth)) {
				const lookup = this.results.getStateById(inTree.test.item.extId)?.[1];
				consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): lookup → ${lookup}`);
				inTree.ownDuration = lookup?.ownDuration;
				refreshComputedState(computedStateAccessor, inTree, lookup?.ownComputedState ?? TestResultState.Unset).forEach(i => i.fireChange());
				consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): inTree.ownDuration → ${inTree.ownDuration}`);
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

			// Skip refreshing the duration if we can trivially tell it didn't change.
			const refreshDuration = ev.reason === TestResultItemChangeReason.OwnStateChange && ev.previousOwnDuration !== result.ownDuration;
			// For items without children, always use the computed state. They are
			// either leaves (for which it's fine) or nodes where we haven't expanded
			// children and should trust whatever the result service gives us.
			const explicitComputed = item.children.size ? undefined : result.computedState;

			item.retired = !!result.retired;
			consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): item.retired → ${item.retired}`);
			consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): item.ownState → ${item.ownState}`);
			consoleObservableLogger.debug(`constructor(lastState=${lastState},testService=${testService},results=${results}): item.ownDuration → ${item.ownDuration}`);
			item.ownState = result.ownComputedState;
			item.ownDuration = result.ownDuration;
			item.fireChange();

			refreshComputedState(computedStateAccessor, item, explicitComputed, refreshDuration).forEach(i => i.fireChange());
		}));

		for (const test of testService.collection.all) {
			this.storeItem(this.createItem(test));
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
					const item = this.createItem(op.item);
					this.storeItem(item);
					break;
				}

				case TestDiffOpType.Update: {
					const patch = op.item;
					const existing = this.items.get(patch.extId);
					if (!existing) {
						consoleObservableLogger.debug(`applyDiff(diff=${diff}): existing → ${existing}`);
						break;
					}

					// parent needs to be re-rendered on an expand update, so that its
					// children are rewritten.
					const needsParentUpdate = existing.test.expand === TestItemExpandState.NotExpandable && patch.expand;
					existing.update(patch);
					if (needsParentUpdate) {
						this.changedParents.add(existing.parent);
					} else {
						this.resortedParents.add(existing.parent);
					}
					break;
				}

				case TestDiffOpType.Remove: {
					const toRemove = this.items.get(op.itemId);
					if (!toRemove) {
						consoleObservableLogger.debug(`applyDiff(diff=${diff}): toRemove → ${toRemove}`);
						break;
					}

					// Removing the first element will cause the root to be hidden.
					// Changing first-level elements will need the root to re-render if
					// there are no other controllers with items.
					const parent = toRemove.parent;
					const affectsRootElement = toRemove.depth === 1 && (parent?.children.size === 1 || !Iterable.some(this.rootsWithChildren, (_, i) => i === 1));
					this.changedParents.add(affectsRootElement ? null : parent);

					const queue: Iterable<TestExplorerTreeElement>[] = [[toRemove]];
					while (queue.length) {
						consoleObservableLogger.debug(`applyDiff(diff=${diff}): affectsRootElement → ${affectsRootElement}`);
						for (const item of queue.pop()!) {
							if (item instanceof TreeTestItemElement) {
								queue.push(this.unstoreItem(item));
							}
						}
					}

					if (parent instanceof TreeTestItemElement) {
						refreshComputedState(computedStateAccessor, parent, undefined, !!parent.duration).forEach(i => i.fireChange());
					}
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
		for (const parent of this.changedParents) {
			if (!parent || tree.hasElement(parent)) {
				tree.setChildren(parent, getChildrenForParent(this.lastState, this.rootsWithChildren, parent), { diffIdentityProvider: testIdentityProvider });
			}
		}

		for (const parent of this.resortedParents) {
			if (!parent || tree.hasElement(parent)) {
				tree.resort(parent, false);
			}
		}

		this.changedParents.clear();
		this.resortedParents.clear();
		consoleObservableLogger.debug(`<<< Exiting applyTo(tree=${tree})`);
	}

	/**
	 * @inheritdoc
	 */
	public expandElement(element: TestItemTreeElement, depth: number): void {
		if (!(element instanceof TreeTestItemElement)) {
			consoleObservableLogger.debug(`>>> Entering expandElement(element=${element},depth=${depth})`);
			consoleObservableLogger.debug(`<<< Exiting expandElement(element=${element},depth=${depth})`);
			return;
		}

		if (element.test.expand === TestItemExpandState.NotExpandable) {
			return;
		}

		this.testService.collection.expand(element.test.item.extId, depth);
	}

	private createItem(item: InternalTestItem): TreeTestItemElement {
		consoleObservableLogger.debug(`>>> Entering createItem(item=${item})`);
		const parentId = TestId.parentId(item.item.extId);
		consoleObservableLogger.debug(`createItem(item=${item}): parentId → ${parentId}`);
		const parent = parentId ? this.items.get(parentId)! : null;
		consoleObservableLogger.debug(`createItem(item=${item}): parent → ${parent}`);
		consoleObservableLogger.debug(`<<< Exiting createItem(item=${item})`);
		return new TreeTestItemElement(item, parent, n => this.changedParents.add(n));
	}

	private unstoreItem(treeElement: TreeTestItemElement) {
		consoleObservableLogger.debug(`>>> Entering unstoreItem(treeElement=${treeElement})`);
		const parent = treeElement.parent;
		parent?.children.delete(treeElement);
		this.items.delete(treeElement.test.item.extId);
		consoleObservableLogger.debug(`>>> Entering storeItem(treeElement=${treeElement})`);
		consoleObservableLogger.debug(`storeItem(treeElement=${treeElement}): treeElement.retired → ${treeElement.retired}`);
		consoleObservableLogger.debug(`storeItem(treeElement=${treeElement}): treeElement.ownState → ${treeElement.ownState}`);
		consoleObservableLogger.debug(`storeItem(treeElement=${treeElement}): treeElement.ownDuration → ${treeElement.ownDuration}`);
		consoleObservableLogger.debug(`<<< Exiting storeItem(treeElement=${treeElement})`);
		consoleObservableLogger.debug(`<<< Exiting unstoreItem(treeElement=${treeElement})`);
		return treeElement.children;
	}

	private storeItem(treeElement: TreeTestItemElement) {
		treeElement.parent?.children.add(treeElement);
		this.items.set(treeElement.test.item.extId, treeElement);

		// The first element will cause the root to be shown. The first element of
		// a parent may need to re-render it for #204805.
		const affectsParent = treeElement.parent?.children.size === 1;
		const affectedParent = affectsParent ? treeElement.parent.parent : treeElement.parent;
		this.changedParents.add(affectedParent);
		if (affectedParent?.depth === 0) {
			this.changedParents.add(null);
		}

		if (treeElement.depth === 0 || isCollapsedInSerializedTestTree(this.lastState, treeElement.test.item.extId) === false) {
			this.expandElement(treeElement, 0);
		}

		const prevState = this.results.getStateById(treeElement.test.item.extId)?.[1];
		if (prevState) {
			treeElement.retired = !!prevState.retired;
			treeElement.ownState = prevState.computedState;
			treeElement.ownDuration = prevState.ownDuration;

			refreshComputedState(computedStateAccessor, treeElement, undefined, !!treeElement.ownDuration).forEach(i => i.fireChange());
		}
	}
}
