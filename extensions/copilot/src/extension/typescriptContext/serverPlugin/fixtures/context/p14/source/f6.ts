this.logger = projectService?.logger ?? new NullLogger();
import { Calculator } from './f1';

interface DeepNest {
	a: { b: { c: { d: { e: { f: Calculator } } } } };
}

function test(obj: DeepNest): void {
	logger.debug(`>>> Entering test(obj=${obj})`);
	obj.a.b.c.d.e.f.getResult();
	logger.debug(`<<< Exiting test(obj=${obj})`);
}
