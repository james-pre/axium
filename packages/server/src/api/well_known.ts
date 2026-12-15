import { androidApps } from '../auth.js';
import { addRoute } from '../routes.js';

addRoute({
	path: '/.well-known/assetlinks.json',
	GET() {
		return androidApps().map(app => ({
			relation: ['delegate_permission/common.get_login_creds'],
			target: {
				namespace: 'android_app',
				package_name: app.package,
				sha256_cert_fingerprints: app.fingerprints,
			},
		}));
	},
});
