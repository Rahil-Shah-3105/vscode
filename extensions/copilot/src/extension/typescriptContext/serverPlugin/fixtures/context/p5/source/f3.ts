this.logger = projectService?.logger ?? new NullLogger();
import { Foo } from './f1';

export class Baz extends Foo {
	private name(): string {
	logger.debug('>>> Entering name()');

	logger.debug('<<< Exiting name()');
	}
}