# Fork de MeTube

Fork personnel de [alexta69/metube](https://github.com/alexta69/metube), déployé sur un VPS accessible uniquement via Tailscale.

Ce qui diffère de l'original :

| Fichier | Rôle |
| --- | --- |
| `.github/workflows/fork-sync-build.yml` | Synchronise avec l'original chaque nuit et publie l'image `ghcr.io/eliebsd/metube` |
| `deploy/docker-compose.yml` | Déploiement sur le VPS (MeTube + Watchtower) |
| `ui/src/app/fork/` | Page simple (coller un lien → MP4 meilleure qualité, enregistré automatiquement sur l'appareil) et bascule vers l'interface d'origine (« Mode avancé » ; un rechargement revient toujours à la page simple) |
| `app/fork_cleanup.py` | Nettoyage du disque, lancé par le service `metube-cleanup` du compose |
| `ui/src/main.ts`, `ui/src/index.html` | Seules lignes modifiées de l'original : elles démarrent `ShellComponent` au lieu de `App` |
| `FORK.md` | Ce fichier |

Pour limiter les conflits avec l'original, on ne modifie pas ses fichiers quand on peut l'éviter (`README.md`, ses workflows…). On ajoute plutôt nos propres fichiers.

## Mises à jour automatiques

```
alexta69/metube ──(chaque nuit, 03:30 UTC)──► ElieBsd/metube ──build──► ghcr.io/eliebsd/metube:latest ──(Watchtower)──► VPS
```

1. Le workflow `fork-sync-build` fusionne `upstream/master` dans notre `master`. L'original met yt-dlp à jour presque chaque jour dans `uv.lock` : c'est comme ça que notre image reste à jour.
2. Si l'original a changé, ou si on pousse nos propres modifications, l'image est reconstruite et publiée avec les tags `latest`, `AAAA.MM.JJ` et `sha-xxxxxxx`.
3. Sur le VPS, Watchtower vérifie toutes les heures s'il y a une nouvelle image et redémarre MeTube avec.

Lancer une synchro à la main : onglet **Actions** → **fork-sync-build** → **Run workflow**, ou :

```bash
gh workflow run fork-sync-build.yml
```

Les workflows d'origine (`build`, `update-yt-dlp`) ont besoin de secrets de l'original. Ils sont désactivés dans les réglages Actions du fork, sans modifier leurs fichiers.

### Token de synchro (recommandé)

Le `GITHUB_TOKEN` par défaut ne peut pas pousser un commit qui modifie `.github/workflows/`. Quand l'original modifie ses workflows, la synchro échouera donc avec un message qui le signale. Pour éviter ça :

1. Créer un fine-grained token sur https://github.com/settings/personal-access-tokens/new :
   - accès au seul dépôt `ElieBsd/metube` ;
   - permissions **Contents : Read and write** et **Workflows : Read and write**.
2. L'ajouter comme secret `SYNC_TOKEN` dans le dépôt :
   ```bash
   gh secret set SYNC_TOKEN --repo ElieBsd/metube
   ```

### En cas de conflit

Si nos modifications touchent les mêmes lignes qu'une mise à jour de l'original, le workflow échoue (GitHub envoie un e-mail) sans rien pousser. Pour corriger :

```bash
git fetch upstream
git merge upstream/master
# résoudre les conflits, puis :
git commit
git push
```

Le push relance le build.

## Déploiement sur le VPS

Prérequis : Docker avec le plugin Compose, et Tailscale connecté au même tailnet que tes appareils.

```bash
mkdir -p ~/metube && cd ~/metube
curl -fsSLO https://raw.githubusercontent.com/ElieBsd/metube/master/deploy/docker-compose.yml
printf 'PUID=%s\nPGID=%s\n' "$(id -u)" "$(id -g)" > .env
docker compose up -d
```

Le fichier `.env` fait en sorte que les fichiers téléchargés appartiennent à ton utilisateur.

Si le package ghcr.io est privé (c'est le réglage par défaut), il faut d'abord se connecter avec un token classique qui a le scope `read:packages`, puis décommenter la ligne `config.json` de Watchtower dans le compose :

```bash
docker login ghcr.io -u ElieBsd
```

On peut aussi rendre le package public (le code l'est déjà) : https://github.com/users/ElieBsd/packages/container/metube/settings → **Change visibility**.

### Exposer sur le tailnet

MeTube n'écoute que sur `127.0.0.1:8081`. Tailscale le publie en HTTPS, seulement pour les appareils du tailnet :

```bash
tailscale serve status
sudo tailscale serve --bg --https=8443 8081
```

Regarde d'abord `tailscale serve status` : une commande `serve` sur un port déjà utilisé **remplace** le service qui y était. Sur `ml-vps`, le port 443 sert le site de révision CS-433, c'est pour ça que MeTube utilise 8443 (Tailscale accepte 443, 8443 et 10000 pour HTTPS).

L'URL est alors `https://ml-vps.<tailnet>.ts.net:8443`. HTTPS doit être activé pour le tailnet (console Tailscale → DNS → **HTTPS Certificates**). N'utilise **pas** `tailscale funnel`, qui rendrait le service public.

### Espace disque

Les vidéos ne restent pas indéfiniment sur le VPS :

- **Bouton ×** de la page simple : supprime l'entrée **et** le fichier. C'est la même chose pour « Clear » en mode avancé, grâce à `DELETE_FILE_ON_TRASHCAN=true`.
- **Service `metube-cleanup`** : toutes les 6 heures, il supprime (entrée + fichier) les téléchargements de plus de 7 jours, ainsi que les fichiers orphelins de plus de 7 jours (téléchargements partiels…). Le dossier `.metube` n'est jamais touché.

Pour changer la durée de conservation, ajoute par exemple `MAX_AGE_DAYS=2` dans le `.env` du VPS, puis lance `docker compose up -d`. Pour voir ce que fait le nettoyage :

```bash
docker logs metube-cleanup
```

Le réglage `CLEAR_COMPLETED_AFTER` de MeTube n'est pas utilisé : ses minuteries sont perdues à chaque redémarrage du conteneur, donc à chaque mise à jour.

### Cookies (YouTube « confirm you're not a bot », posts X protégés)

L'image inclut déjà le plugin anti-bot `bgutil-pot`, ce qui suffit souvent. Sinon :

1. Exporter les cookies du site au format `cookies.txt` avec une extension de navigateur, de préférence depuis un compte secondaire.
2. Les importer dans l'interface de MeTube (Advanced Options → cookies). Ils sont stockés dans `downloads/.metube`.

Voir [Using browser cookies](https://github.com/alexta69/metube/wiki/Using-browser-cookies) dans le wiki de l'original.

## Développement de l'interface

L'interface est une app Angular dans `ui/`, et le backend Python est dans `app/`. Voir `CONTRIBUTING.md` et `AGENTS.md` pour lancer le projet en local.
