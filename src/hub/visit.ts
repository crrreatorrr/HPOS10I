// How this page load began. main.ts imports this before anything else, because other modules read the
// address while they load (core/dev.ts): after a sign-in the SDK first puts back the query and fragment
// the player left, and takes `state` out of the address. The ticket stays for HubClient.init.
//
// Nothing of the game may be imported here, or it would run first.

import { beginVisit } from './sdk_next';

if (typeof window !== 'undefined') beginVisit(__HUB_URL__);
