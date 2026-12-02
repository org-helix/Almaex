import { headers } from 'next/headers';
import { db, schema } from '../db';

/** What someone sees opening the server's address in a browser: its state and what to do next. */
export default async function Home() {
  const h = await headers();
  const host = h.get('host') ?? '';
  const address = `${h.get('x-forwarded-proto') ?? 'http'}://${host}`;
  const ready = (await db().select().from(schema.instance).limit(1)).length > 0;
  const fr = !(h.get('accept-language') ?? 'fr').toLowerCase().startsWith('en');

  return (
    <main>
      <h1>Helix Study</h1>
      <p className="status">
        {ready
          ? fr ? 'Serveur prêt.' : 'Server ready.'
          : fr ? 'Serveur installé, en attente de configuration.' : 'Server installed, waiting for setup.'}
      </p>
      <p>
        {fr
          ? 'Dans l’app Helix Study, choisissez « J’ai déjà un serveur » et saisissez cette adresse :'
          : 'In the Helix Study app, choose “I already have a server” and enter this address:'}
      </p>
      <p>
        <code>{address}</code>
      </p>
      {!ready && (
        <small>
          {fr
            ? 'Le premier compte créé depuis l’app devient le propriétaire de ce serveur : faites-le maintenant.'
            : 'The first account created from the app owns this server: do it now.'}
        </small>
      )}
    </main>
  );
}
