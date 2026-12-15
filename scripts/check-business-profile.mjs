// Node 24. Run with the same public inputs as the proposed release.
import {checkBusinessProfile} from '../lib/business-profile.ts';

const {issues}=checkBusinessProfile(process.env);
if(issues.length) {
  console.error('Public seller profile is incomplete. Check the following missing or invalid build settings.');
  for(const key of issues) console.error('  '+key);
  console.error('See docs/customer-information.md for the accepted formats.');
  process.exitCode=1;
} else {
  console.log('Public seller profile format checks passed. Confirm the identity, addresses and monitored inboxes before launch.');
}
