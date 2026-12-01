# Automatic deployment of the existing public website

The site at https://seleneweb.chrisvdw.net was deployed manually. GitHub's Verify
workflow only checks code; it does not upload anything. The new **Deploy public
website** workflow publishes pushes to **master**. Feature branches, including
`further-improvements-v2.0`, must be merged into master before going live.

## 1. Prepare a dedicated deployment account — VPS terminal

Log in with your existing SSH account. Check whether `deploy` exists:

```bash
id deploy
```

If it does not exist, create it:

```bash
sudo adduser --disabled-password --gecos '' deploy
```

This account should not belong to sudo or docker groups. If it already exists
with broader access or belongs to another application, stop and inspect before
reusing it. Create the directories and grant ownership of these two directories
only (no recursive ownership changes to previous releases):

```bash
sudo install -d -m 755 /var/www/selene-web /var/www/selene-web/releases
sudo chown deploy:deploy /var/www/selene-web /var/www/selene-web/releases
sudo install -d -o deploy -g deploy -m 700 /home/deploy/.ssh
command -v rsync
```

If rsync is missing, install it with `sudo apt install rsync`.
The existing `current` symlink and older root-owned releases can stay as they are.
Owning the parent directory lets deploy switch the symlink without sudo. No Nginx,
Docker, HTTPS, or existing application configuration changes are needed.

## 2. Create a dedicated key — your computer

```bash
ssh-keygen -t ed25519 -f ~/.ssh/selene-github-deploy -C selene-github-deploy
```

Use an empty passphrase for this automation-only key. If that filename already
exists, do not overwrite it. Display the **public** key:

```bash
cat ~/.ssh/selene-github-deploy.pub
```

On the VPS, edit the authorized keys file:

```bash
sudo nano /home/deploy/.ssh/authorized_keys
```

Append one line containing `restrict ` followed by the complete public key,
for example `restrict ssh-ed25519 AAAA... selene-github-deploy`. Preserve existing
keys. Then run:

```bash
sudo chown deploy:deploy /home/deploy/.ssh/authorized_keys
sudo chmod 600 /home/deploy/.ssh/authorized_keys
```

Never copy the private key to the VPS or into this repository.

## 3. Verify the server identity and key login

In your already trusted VPS SSH session, obtain the public host key:

```bash
sudo cat /etc/ssh/ssh_host_ed25519_key.pub
```

On your computer, create a file `~/.ssh/selene-known-hosts` containing a single
line: your VPS hostname/IP, a space, and the `ssh-ed25519 AAAA...` portion of that
public host key. Use exactly the same hostname/IP you will put in `VPS_HOST`.
For example: `5.223.43.0 ssh-ed25519 AAAA...` (replace the example key).

Test from your computer, substituting your actual host:

```bash
ssh -i ~/.ssh/selene-github-deploy -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=~/.ssh/selene-known-hosts deploy@YOUR_VPS_HOST 'test -w /var/www/selene-web && test -w /var/www/selene-web/releases && echo "Deployment access ready"'
```

It should print `Deployment access ready` without a login password prompt. This
workflow assumes the standard SSH port 22 used by the existing SSH command.

## 4. Configure GitHub

In the repository, open **Settings → Secrets and variables → Actions → New
repository secret**, and create:

| Name | Value |
| --- | --- |
| `VPS_HOST` | VPS hostname or IP, matching your verified host-key line |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | Full contents of your computer's `~/.ssh/selene-github-deploy`, including BEGIN/END lines |
| `VPS_KNOWN_HOSTS` | Full verified line from `~/.ssh/selene-known-hosts` |

Enter the private key directly into GitHub's secret field; do not paste it into
chat or commit it. The SSH login password and website admin password are not used.
If repository Settings are unavailable, a repository administrator must add these
secrets. See [GitHub's secrets instructions](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).

The workflow uses a GitHub environment named `production`. Existing environment
approval or branch rules still apply. Allow master to deploy there.

## 5. Publish the workflow and changes

Commit the new workflow, download script, and guides on the current working branch,
push it, and merge the reviewed changes into **master**. That push starts deployment.
No commit or push has been performed automatically by these setup instructions.

Once the workflow is on master, you can also use **Actions → Deploy public website
→ Run workflow → master**. Manual runs on other branches intentionally skip deployment.

The workflow checks and tests the code, builds for the public HTTPS address, bundles
notebook downloads, and uploads to a unique release folder. Only after upload succeeds
does it switch `current`. It verifies the public `deployment-version.txt` against the
commit SHA, so a green run confirms the expected revision was served.

Deployments are serialized, and a new push does not cancel an in-progress upload.
An upload/build failure leaves the old version active. A failure at the final public
verification step can mean the new release is already active: inspect the site before
retrying. No automatic rollback is performed.

## 6. Verify and roll back if needed

Check the Actions run and https://seleneweb.chrisvdw.net/deployment-version.txt.
Then test the homepage, a notebook download, and the protected admin page.

Previous release directories are retained. To roll back from your VPS admin session,
list them and choose the known-good directory name:

```bash
ls -lt /var/www/selene-web/releases
```

Replace `PREVIOUS_RELEASE` below; stop if the temporary link already exists:

```bash
sudo -u deploy ln -s /var/www/selene-web/releases/PREVIOUS_RELEASE /var/www/selene-web/rollback-next
sudo -u deploy mv -Tf /var/www/selene-web/rollback-next /var/www/selene-web/current
```

No Nginx reload is required. Revert the bad commit on master as well, otherwise a
future deployment will publish it again. Monitor disk space and remove obsolete
release directories only after identifying the current and rollback releases.
