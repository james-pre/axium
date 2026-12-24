import themeCSS from '@axium/client/theme.css?inline';
import { mount } from 'svelte';
import Editor from './Editor.svelte';

const style = document.createElement('style');
style.textContent = themeCSS;
document.head.append(style);

const { promise: port, resolve } = Promise.withResolvers<MessagePort>();
addEventListener('message', ({ ports }) => ports.length && resolve(ports[0]), { once: true });

mount(Editor, { target: document.body, props: { port: await port } });
