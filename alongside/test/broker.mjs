import aedesMod from 'aedes';
import { createServer } from 'aedes-server-factory';
const A = aedesMod.Aedes || aedesMod;
const aedes = A.createBroker ? await A.createBroker() : A();
const server = createServer(aedes, { ws: true });
server.listen(8883, () => console.log('ws broker on 8883'));
