import { init } from '@axium/mobile';
import './authenticator';
import './push';
import './unifiedpush';
import Home from './Home.svelte';
import { listenForRequests } from './requests';

listenForRequests();
init(Home);
