import mime from 'mime';

/** Icon names by MIME type, or by the part before the slash */
const icons = {
	'application/epub+zip': 'book',
	'application/gzip': 'file-zipper',
	'application/json': 'brackets-curly',
	'application/octet-stream': 'file',
	'application/pdf': 'file-invoice',
	'application/pgp-signature': 'file-signature',
	'application/vnd.amazon.ebook': 'book',
	'application/vnd.amazon.mobi8-ebook': 'book',
	'application/vnd.oasis.opendocument.presentation': 'file-video',
	'application/vnd.oasis.opendocument.spreadsheet': 'file-spreadsheet',
	'application/vnd.oasis.opendocument.text': 'file-contract',
	'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'file-video',
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'file-spreadsheet',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'file-contract',
	'application/vnd.rar': 'box-archive',
	'application/x-7z-compressed': 'file-zipper',
	'application/x-bzip': 'file-zipper',
	'application/x-bzip2': 'file-zipper',
	'application/x-httpd-php': 'brands/php',
	'application/x-javascript': 'brands/square-js',
	'application/x-mobipocket-ebook': 'book',
	'application/x-sh': 'square-terminal',
	'application/x-tar': 'box-archive',
	'application/x-xz': 'file-zipper',
	'application/xml': 'code',
	'application/zip': 'file-zipper',
	audio: 'waveform-lines',
	image: 'image',
	'image/gif': 'gif',
	'image/svg+xml': 'file-svg',
	'image/vnd.microsoft.icon': 'icons',
	'inode/directory': 'folder',
	'text/calendar': 'calendar-day',
	'text/css': 'brands/css',
	'text/csv': 'file-csv',
	'text/html': 'code',
	'text/javascript': 'brands/square-js',
	'text/markdown': 'brands/markdown',
	'text/plain': 'file-lines',
	'text/rust': 'brands/rust',
	'text/x-go': 'brands/golang',
	'text/x-php': 'brands/php',
	'text/x-sass': 'brands/sass',
	'text/x-uri': 'link-simple',
	'text/xml': 'code',
	'text/vcard': 'address-card',
	video: 'clapperboard-play',
} as const;

export function forMime(mimeType: string) {
	if (mimeType in icons) return icons[mimeType as keyof typeof icons];
	const [prefix] = mimeType.split('/');
	if (prefix in icons) return icons[prefix as keyof typeof icons];
	return 'file';
}

export function forPath(path: string) {
	const type = mime.getType(path) || 'application/octet-stream';
	return forMime(type);
}
