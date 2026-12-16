import { Button, Callout, CopyButton, Input, Label } from '@moondreamsdev/dreamer-ui/components';
import { useActionModal } from '@moondreamsdev/dreamer-ui/hooks';
import { join } from '@moondreamsdev/dreamer-ui/utils';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AngeliaLogo } from '@components/AngeliaLogo';
import {
  addDebugProfile,
  describeFailure,
  EMAIL_PATTERN,
  isAdminUser,
  listDebugProfiles,
  removeDebugProfile,
  toDebugProfileId,
  type DebugProfile,
  type ShownError,
} from '@/lib/admin';
import { getFirebase, isFirebaseConfigured } from '@/lib/firebase';

type AuthState = { status: 'loading' } | { status: 'signedOut' } | { status: 'signedIn'; user: User; isAdmin: boolean };

const CARD_CLASS = 'rounded-lg border border-foreground/10 bg-foreground/[0.03] p-4';

/** A failure in plain words, with the raw error folded behind Details (the admin always sees it). */
function FailureNotice({ failure }: { failure: ShownError | null }) {
  if (!failure) return null;
  return (
    <div role='alert' className='space-y-2'>
      <p className='text-sm text-destructive'>{failure.text}</p>
      <details className='text-xs text-foreground/60'>
        <summary className='cursor-pointer select-none'>Details</summary>
        <pre className='mt-2 whitespace-pre-wrap break-words rounded-md bg-foreground/5 p-3 font-mono'>{failure.raw}</pre>
        <CopyButton textToCopy={failure.raw} variant='tertiary' size='sm' showCopyText>
          Copy report
        </CopyButton>
      </details>
    </div>
  );
}

/**
 * Ties a `Label` to its `Input`. dreamer-ui's Input always sets its own `id`, so `htmlFor` can't reach it:
 * the label gets an id the input names as `aria-labelledby` (screen readers read the label), and clicking
 * the label focuses the input.
 */
function useFieldLabel(name: string) {
  const inputRef = useRef<HTMLInputElement>(null);
  const labelId = `${name}-label`;
  return {
    labelProps: {
      id: labelId,
      onClick: () => {
        inputRef.current?.focus();
      },
    },
    inputProps: { ref: inputRef, 'aria-labelledby': labelId },
  };
}

function SignInCard() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState<ShownError | null>(null);
  const emailField = useFieldLabel('admin-email');
  const passwordField = useFieldLabel('admin-password');

  const run = async (action: () => Promise<unknown>) => {
    setIsBusy(true);
    setFailure(null);
    try {
      await action();
    } catch (error) {
      setFailure(describeFailure(error, 'sign you in'));
    } finally {
      setIsBusy(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void run(() => {
      return signInWithEmailAndPassword(getFirebase().auth, email.trim(), password);
    });
  };

  return (
    <div className={join(CARD_CLASS, 'space-y-4')}>
      <p className='text-foreground/80'>Sign in with the admin account you use in the Angelia app.</p>
      <form className='space-y-3' onSubmit={handleSubmit}>
        <div className='space-y-1'>
          <Label {...emailField.labelProps}>Email</Label>
          <Input
            {...emailField.inputProps}
            type='email'
            autoComplete='email'
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
        </div>
        <div className='space-y-1'>
          <Label {...passwordField.labelProps}>Password</Label>
          <Input
            {...passwordField.inputProps}
            type='password'
            autoComplete='current-password'
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
        </div>
        <div className='flex flex-col gap-2 sm:flex-row'>
          <Button type='submit' loading={isBusy} disabled={!email.trim() || !password}>
            Sign in
          </Button>
          <Button
            type='button'
            variant='outline'
            disabled={isBusy}
            onClick={() => {
              void run(() => {
                return signInWithPopup(getFirebase().auth, new GoogleAuthProvider());
              });
            }}
          >
            Continue with Google
          </Button>
        </div>
      </form>
      <FailureNotice failure={failure} />
    </div>
  );
}

function DebugUsersSection({ user }: { user: User }) {
  const { confirm } = useActionModal();
  const [profiles, setProfiles] = useState<DebugProfile[] | null>(null);
  const [loadFailure, setLoadFailure] = useState<ShownError | null>(null);
  const [email, setEmail] = useState('');
  const [inputError, setInputError] = useState<string | undefined>(undefined);
  const emailField = useFieldLabel('debug-email');
  const [isSaving, setIsSaving] = useState(false);
  const [failure, setFailure] = useState<ShownError | null>(null);

  const load = useCallback(async () => {
    try {
      setProfiles(await listDebugProfiles());
      setLoadFailure(null);
    } catch (error) {
      setLoadFailure(describeFailure(error, 'load the debug list'));
    }
  }, []);

  // The first load; `load` refreshes after a change or a retry.
  useEffect(() => {
    let isCurrent = true;
    listDebugProfiles()
      .then((loaded) => {
        if (isCurrent) setProfiles(loaded);
      })
      .catch((error: unknown) => {
        if (isCurrent) setLoadFailure(describeFailure(error, 'load the debug list'));
      });
    return () => {
      isCurrent = false;
    };
  }, []);

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    const id = toDebugProfileId(email);
    if (!EMAIL_PATTERN.test(id)) {
      setInputError('Enter a valid email address.');
      return;
    }
    if (profiles?.some((profile) => {
      return profile.email === id;
    })) {
      setInputError('That email is already on the list.');
      return;
    }
    setInputError(undefined);
    setFailure(null);
    setIsSaving(true);
    try {
      await addDebugProfile(id, user.uid);
      setEmail('');
      await load();
    } catch (error) {
      setFailure(describeFailure(error, 'add that email'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async (profileEmail: string) => {
    const isConfirmed = await confirm({
      title: 'Remove this email?',
      message: `${profileEmail} will stop seeing error details in the app.`,
      confirmText: 'Remove',
      destructive: true,
    });
    if (!isConfirmed) return;
    setFailure(null);
    try {
      await removeDebugProfile(profileEmail);
      await load();
    } catch (error) {
      setFailure(describeFailure(error, 'remove that email'));
    }
  };

  const renderList = () => {
    if (loadFailure) {
      return (
        <div className={join(CARD_CLASS, 'space-y-3')}>
          <FailureNotice failure={loadFailure} />
          <Button
            variant='outline'
            size='sm'
            onClick={() => {
              void load();
            }}
          >
            Try again
          </Button>
        </div>
      );
    }
    if (profiles === null) return <p className={join(CARD_CLASS, 'text-sm text-foreground/60')}>Loading the list…</p>;
    if (profiles.length === 0) {
      return (
        <p className={join(CARD_CLASS, 'text-sm text-foreground/60')}>
          No one yet. Add an email to let them see error details.
        </p>
      );
    }
    return (
      <ul className='divide-y divide-foreground/10 rounded-lg border border-foreground/10'>
        {profiles.map((profile) => {
          return (
            <li key={profile.email} className='flex items-center justify-between gap-3 px-4 py-3'>
              <span className='min-w-0'>
                <span className='block break-all font-medium text-foreground'>{profile.email}</span>
                <span className='block text-xs text-foreground/60'>
                  Added {new Date(profile.addedAt).toLocaleDateString()}
                </span>
              </span>
              <Button
                variant='outline'
                size='sm'
                className='shrink-0'
                aria-label={`Remove ${profile.email}`}
                onClick={() => {
                  void handleRemove(profile.email);
                }}
              >
                Remove
              </Button>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <section className='space-y-4'>
      <div className='space-y-2'>
        <h2 className='text-2xl font-semibold text-foreground'>Debug users</h2>
        <p className='text-foreground/80 leading-relaxed'>
          When something fails in the app, these people get a <strong>Details</strong> link with the full report:
          what failed, the raw error, the app version and the screen, ready to copy and pass on. Everyone else
          sees only the friendly message. It works as soon as they sign in to the app with that email (it must be
          verified).
        </p>
      </div>

      <form noValidate className='space-y-2' onSubmit={(event) => {
          void handleAdd(event);
        }}>
        <Label {...emailField.labelProps}>Add someone by email</Label>
        <div className='flex flex-col gap-2 sm:flex-row sm:items-start'>
          <div className='flex-1'>
            <Input
              {...emailField.inputProps}
              type='email'
              placeholder='name@example.com'
              value={email}
              errorMessage={inputError}
              onChange={(event) => {
                setEmail(event.target.value);
                setInputError(undefined);
              }}
            />
          </div>
          <Button type='submit' size='sm' className='h-[34px]' loading={isSaving} disabled={!email.trim()}>
            Add
          </Button>
        </div>
      </form>

      <FailureNotice failure={failure} />
      {renderList()}
    </section>
  );
}

/** `/admin`: sign-in gated. The admin manages the debug list; anyone else is told this page isn't for them. */
export default function Admin() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    document.title = 'Angelia admin';
    if (!isFirebaseConfigured) return undefined;
    return onAuthStateChanged(getFirebase().auth, (user) => {
      if (!user) {
        setAuth({ status: 'signedOut' });
        return;
      }
      void isAdminUser(user).then((isAdmin) => {
        setAuth({ status: 'signedIn', user, isAdmin });
      });
    });
  }, []);

  const renderBody = () => {
    if (!isFirebaseConfigured) {
      return (
        <Callout
          variant='warning'
          title="The admin page isn't set up on this build"
          description='This build has no Firebase web settings (the VITE_FIREBASE_* values), so it cannot sign in.'
        />
      );
    }
    if (auth.status === 'loading') return <p className='text-foreground/60'>Loading…</p>;
    if (auth.status === 'signedOut') return <SignInCard />;
    const signOutButton = (
      <Button
        variant='outline'
        size='sm'
        onClick={() => {
          void signOut(getFirebase().auth);
        }}
      >
        Sign out
      </Button>
    );
    if (!auth.isAdmin) {
      return (
        <div className={join(CARD_CLASS, 'space-y-3')}>
          <p className='text-foreground/80'>
            You&apos;re signed in as <strong>{auth.user.email}</strong>. This page is only for the Angelia admin.
          </p>
          {signOutButton}
        </div>
      );
    }
    return (
      <div className='space-y-10'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <p className='text-sm text-foreground/60'>
            Signed in as <strong className='text-foreground'>{auth.user.email}</strong>
          </p>
          {signOutButton}
        </div>
        <DebugUsersSection user={auth.user} />
      </div>
    );
  };

  return (
    <div className='page flex flex-col items-center overflow-y-auto'>
      <div className='w-full max-w-3xl px-6 pt-16 pb-28 md:py-24 space-y-12'>
        <header className='flex items-start justify-start'>
          <Link to='/' className='flex items-center gap-3 hover:opacity-80 transition-opacity'>
            <AngeliaLogo className='w-12 h-12 md:w-14 md:h-14' />
            <span className='text-2xl md:text-3xl font-bold text-foreground'>Angelia</span>
          </Link>
        </header>
        <h1 className='text-4xl md:text-5xl font-bold'>Admin</h1>
        {renderBody()}
      </div>
    </div>
  );
}
