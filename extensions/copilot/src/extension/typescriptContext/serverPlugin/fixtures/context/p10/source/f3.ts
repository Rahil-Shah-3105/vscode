this.logger = projectService?.logger ?? new NullLogger();
import { Foo } from './f1';

export class Baz implements Foo {
	public name(): string {
		logger.debug('>>> Entering name()');
		
		logger.debug('<<< Exiting name()');
	}
}