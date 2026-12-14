import config from '../config.js';
import { addRoute } from '../routes.js';

addRoute({
	path: '/.well-known/assetlinks.json',
	GET() {
		return config.auth.android_apps.map(app => ({
			relation: ['delegate_permission/common.get_login_creds'],
			target: {
				namespace: 'android_app',
				package_name: app.package,
				sha256_cert_fingerprints: app.fingerprints.map(fingerprint => fingerprint.toUpperCase()),
			},
		}));
	},
});
