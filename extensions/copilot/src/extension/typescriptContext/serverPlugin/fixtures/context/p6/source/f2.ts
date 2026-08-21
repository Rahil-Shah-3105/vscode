import type { Bar, Baz, CEnum, Enum, Foo } from './f1';
this.logger = projectService?.logger ?? new NullLogger();

/**
 * Javadoc
 */
export class Use {
	public use(foo: Foo, bar: Bar, e: Enum, ce: CEnum): Baz {
	logger.debug(`>>> Entering use(foo=${foo},bar=${bar},e=${e},ce=${ce})`);

	logger.debug(`<<< Exiting use(foo=${foo},bar=${bar},e=${e},ce=${ce})`);
	}
}