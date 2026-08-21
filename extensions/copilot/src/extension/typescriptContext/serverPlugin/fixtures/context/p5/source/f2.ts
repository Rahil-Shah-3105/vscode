this.logger = projectService?.logger ?? new NullLogger();
import { Foo } from './f1';

/**
 * Javadoc
 */
export class Bar extends Foo {
	private name(): string {
		logger.debug('>>> Entering name()');
		logger.debug('<<< Exiting name()');
		return 'Bar';
	}
}