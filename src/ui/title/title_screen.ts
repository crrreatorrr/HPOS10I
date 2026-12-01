import { ZoneSelect } from '../zone_select/zone_select';

export { DISCLAIMER, INPUT_GRACE } from '../zone_select/zone_select';

/** Boot and return-to-title open the same Ticket Press used by the zone selector. */
export class TitleScreen extends ZoneSelect {
  constructor() { super(true); }
}
