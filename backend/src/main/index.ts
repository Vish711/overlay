// Starts the browser server. `npm start` compiles this, then runs it.

import { start, serverPort, lanAddresses } from './server.js';

const port = serverPort();
start(port, function () {
  if (process.env.FLY_APP_NAME) {
    console.log('Overlay server listening on port ' + port + ' (Fly app ' + process.env.FLY_APP_NAME + ')');
    return;
  }
  console.log('Open http://localhost:' + port);
  const addresses = lanAddresses();
  if (addresses.length > 0) {
    console.log('From another computer, open http://' + addresses[0] + ':' + port);
  }
});
