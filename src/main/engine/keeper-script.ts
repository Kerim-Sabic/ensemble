// The small program that stands between a command and the app, so that the command does not end with the app and its
// output and exit code are kept either way. Perl, because it is part of Git for Windows (as the shell is), of macOS and
// of nearly every Linux; never the app's own exe, which could then not be replaced by an update.
//
// It gets the folder of one try in ENSEMBLE_RUN_DIR and speaks with the app through files in it only, so an app that
// starts later, or a newer one, understands a keeper that an older one left:
//   spec      written before: a line each for the shell, its folder, the hours it goes on without the app, the file the
//             app touches while it is open, and how much output is kept at the start and the end
//   command   what to run, as the agent wrote it
//   pid       made by whoever comes first. Made by the keeper: "1 <pid> <started, ms>", touched every two seconds while
//             it lives, also while it ends what it started: that can take long, and it is let finish. Made by the app:
//             "0", and the command never starts. So a start that was cut short is certain.
//   out.log   what it said. Past the first part: out.1, out.2 …, of which the last are kept and added at the end
//   stop      the app wants it ended, with everything it started
//   group     written by the command's side before it begins, except on Windows: the number of the group all of it is in
//   near      on a Mac only: what the command started, by number and beginning, as long as it could be followed
//   sweeping  another keeper clears up after one that was killed: touched as long as it is at it
//   seen      on Windows only: the programs the command's shell started, by number, with when they came and went
//   swept     it is done with that, and certain that nothing is left. Without it the app sends another
//   exit      written last, by a rename: "<code> <ended, ms> <ended|stopped|left>"
export const KEEPER = String.raw`use strict; use warnings; use POSIX qw(:sys_wait_h setsid); use Fcntl; use Time::HiRes qw(time);
my $dir = $ENV{ENSEMBLE_RUN_DIR} or exit 2; delete $ENV{ENSEMBLE_RUN_DIR};
my $win = $^O =~ /^(msys|cygwin)$/;
my $bare = !$win && !-d '/proc';
chdir '/'; $SIG{HUP} = $SIG{INT} = $SIG{TERM} = 'IGNORE'; $SIG{PIPE} = 'IGNORE';
sub slurp { my ($f) = @_; open(my $h, '<', $f) or return undef; binmode $h; local $/; my $t = <$h>; close $h; $t }
sub ms { int(time() * 1000) }
my ($mark, $child) = ('', 0);
# When the command's keeper began, and what each program answered when it was asked for the mark.
my ($since, $found, $sweep, %said, %mute) = (0, 0, 0);
sub at_it { if (!$sweep) { utime undef, undef, "$dir/pid" } elsif (open(my $h, '>', "$dir/sweeping")) { close $h } }
# A program of the system's that is asked for something. It is waited for with signs of life, but not for ever.
sub done_with {
  my ($kid) = @_; my $t = time();
  while (waitpid($kid, WNOHANG) == 0) { at_it(); kill 'KILL', $kid if time() - $t > 40; select undef, undef, undef, 0.1 }
}
# A program that hangs, whoever's it is, answers only after seconds. So only what began after the command is asked, and
# each once.
sub marked {
  my ($p) = @_; my $began = (stat "/proc/$p")[10] or return 0; return 0 if $began < $since;
  my $who = "$p $began"; return $said{$who} if defined $said{$who}; return 0 if $mute{$who};
  my $e = slurp("/proc/$p/environ"); if (!defined $e || index($e, '=') < 0) { $mute{$who}++; at_it(); return 0 }
  return $said{$who} = index("\0$e", "\0ENSEMBLE_RUN=$mark\0") >= 0 ? 1 : 0;
}
# A Mac shows nobody the mark of another program. What the command started is noted there while it can still be followed,
# by its number and its beginning: one whose own parent has ended since is known by both.
my (%near, $nearer);
sub note_near {
  $nearer = time(); my $had = keys %near; tree(1); return if $had == keys %near;
  if (open(my $h, '>', "$dir/near")) { print $h "$_ $near{$_}\n" for keys %near; close $h }
}
# Everything of the command: what carries its mark or is in a session of what does, and what those started (on Windows by
# the system's own list, for programs that are not the shell's own).
sub tree {
  my ($note) = @_; my (%in, %sid); $sid{$child} = 1 if $child;
  if ($win) {
    opendir(my $d, '/proc') or return; my @all = grep { /^\d+$/ && $_ != $$ } readdir $d; closedir $d;
    my %of; for my $p (@all) { my $s = slurp("/proc/$p/sid"); next unless defined $s; chomp $s; $of{$p} = $s }
    # Its own session is known to its keeper. For another keeper what began right after the first is asked first. What is
    # found then is ended before anybody else is asked.
    if ($child && !$found) { my @own = grep { $of{$_} eq $child } keys %of; if (@own) { $found = 1; return @own } }
    my %began = map { $_ => (stat "/proc/$_")[10] || 0 } keys %of;
    for my $p (sort { $began{$a} <=> $began{$b} } keys %of) {
      next if $sid{$of{$p}} || !marked($p);
      $sid{$of{$p}} = $in{$p} = 1; last if !$found++;
    }
    for my $p (keys %of) { $in{$p} = 1 if $sid{$of{$p}} }
    return keys %in;
  }
  my (%kids, %born, @todo);
  if (!%near) { for (split /\n/, slurp("$dir/near") // '') { my ($p, $at) = split ' ', $_, 2; $near{$p} = $at if $at } }
  # Without a number of ours nothing is looked for by group: 0 is the system's own, and the whole computer is below it.
  for (split /\n/, ${"`"}LC_ALL=C ps -A -o pid=,ppid=,pgid=,lstart=${"`"}) {
    my ($p, $pp, $g, $at) = split ' ', $_, 4; next unless defined $g; push @{$kids{$pp}}, $p; $in{$p} = 1 if $child > 1 && $g == $child;
    $at = join ' ', split ' ', $at // ''; $born{$p} = $at; $in{$p} = 1 if $at && ($near{$p} // '') eq $at;
  }
  if (opendir(my $d, '/proc')) { for my $p (grep { /^\d+$/ && $_ != $$ } readdir $d) { my $e = slurp("/proc/$p/environ"); $in{$p} = 1 if defined $e && index("\0$e", "\0ENSEMBLE_RUN=$mark\0") >= 0 } closedir $d }
  @todo = keys %in; push @todo, $child if $child > 1; while (defined(my $p = shift @todo)) { for (@{$kids{$p} || []}) { push @todo, $_ unless $in{$_}++ } }
  delete @in{0, 1, $$};
  if ($note) { $near{$_} = $born{$_} for grep { $born{$_} } keys %in }
  return keys %in;
}
# For a keeper that clears up after another: the group of its command. The number may be somebody else's by now (a restart
# of the computer): then nothing in that group was there yet when the first keeper last gave a sign.
sub group_left {
  my ($g) = (slurp("$dir/group") // '') =~ /^(\d+)\n/; return 0 unless $g && $g > 1;
  my $sign = (stat "$dir/pid")[9] or return 0;
  for (split /\n/, ${"`"}ps -A -o pgid=,etime=${"`"}) {
    my ($of, $age) = split ' '; next unless $of == $g && $age =~ /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)/;
    return $g if time() - ((($1 || 0) * 24 + ($2 || 0)) * 3600 + $3 * 60 + $4) <= $sign + 3;
  }
  return 0;
}
# On Windows a program of its own (node, an exe) that ends leaves what it started without a way back to it. So its number
# is noted while it is there, with when that was: what was started by that number in that time, and has no parent any
# more, belongs to the command too.
my (%seen, $looked);
sub note_far {
  return unless $win && $child; $looked = time();
  opendir(my $d, '/proc') or return; my @all = grep { /^\d+$/ && $_ != $$ } readdir $d; closedir $d;
  my (%now, $new);
  for my $p (@all) {
    my $s = slurp("/proc/$p/sid"); next unless defined $s; chomp $s; next unless $s eq $child;
    my $x = slurp("/proc/$p/exename"); next if defined $x && $x =~ m{^/(?:usr|bin)/};
    my $w = slurp("/proc/$p/winpid"); next unless defined $w; chomp $w; next unless $w;
    $now{$w} = 1; $new = 1 unless $seen{$w}; $seen{$w} ||= [ms(), 0]; $seen{$w}[1] = 0;
  }
  for my $w (keys %seen) { next if $now{$w} || $seen{$w}[1]; $seen{$w}[1] = ms(); $new = 1 }
  if ($new && open(my $h, '>', "$dir/seen")) { print $h "$_ $seen{$_}[0] $seen{$_}[1]\n" for keys %seen; close $h }
}
# The system's own list: every program with who started it and when. It takes seconds where thousands of programs run, and
# may never come where the service behind it is broken. Only a list with the one who asks in it is whole.
sub listed {
  my ($p) = @_; my $me = slurp("/proc/$$/winpid") // ''; chomp $me;
  for (1 .. 3) {
    my $kid = open(my $h, '-|', ($ENV{SYSTEMROOT} || 'C:/Windows') . '/System32/WindowsPowerShell/v1.0/powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
      q{Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate | ForEach-Object { if ($_.CreationDate) { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } }}) or next;
    my ($text, $t) = ('', time());
    while (1) {
      at_it(); my $in = ''; vec($in, fileno($h), 1) = 1;
      if (select($in, undef, undef, 1)) { last unless sysread $h, $text, 65536, length $text }
      elsif (time() - $t > 40) { kill 'KILL', $kid; last }
    }
    close $h; %$p = ();
    for (split /\n/, $text) { my ($id, $of, $at) = split ' '; $p->{$id} = [$of, $at] if defined $at && $at =~ /^\d+/ }
    return 1 if $p->{$me};
  }
  return 0;
}
# True: nothing of the command is left that could be known.
sub end_orphans {
  return 1 unless $win && %seen;
  my %p; listed(\%p) or return 0;
  my @ours;
  for my $id (keys %p) {
    my ($of, $at) = @{$p{$id}}; my $s = $seen{$of} or next;
    # The number may belong to somebody else by now: then that one began after this.
    next if $p{$of} && $p{$of}[1] <= $at;
    push @ours, $id if $at >= $s->[0] - 2500 && $at <= ($s->[1] || ms()) + 1000;
  }
  # With all they started, out of the same list: who began before its parent is somebody else's, who had that number.
  my (%kids, %in); push @{$kids{$p{$_}[0]}}, $_ for keys %p; $in{$_} = 1 for @ours;
  for (my $i = 0; $i < @ours; $i++) { my $o = $ours[$i]; push @ours, grep { $p{$_}[1] >= $p{$o}[1] && !$in{$_}++ } @{$kids{$o} || []} }
  while (my @some = splice @ours, 0, 100) {
    my $kid = fork(); defined $kid or return 0;
    if (!$kid) { $ENV{MSYS2_ARG_CONV_EXCL} = '*'; open(STDOUT, '>', '/dev/null'); open(STDERR, '>', '/dev/null'); my $k = ($ENV{SYSTEMROOT} || 'C:/Windows') . '/System32/taskkill.exe'; exec { $k } $k, '/F', map { ('/PID', $_) } @some or POSIX::_exit(1) }
    done_with($kid);
  }
  return 1;
}
sub end_all { note_far(); end_near(); end_orphans() }
sub end_near {
  for (1 .. 5) {
    at_it();
    my @p = tree() or last; my @far; my $kid;
    if ($win) {
      # Only these can have children the shell knows nothing of. The system's own way to find them can take seconds.
      for my $p (@p) { my $x = slurp("/proc/$p/exename"); next if defined $x && $x =~ m{^/(?:usr|bin)/}; my $w = slurp("/proc/$p/winpid"); if (defined $w) { chomp $w; push @far, $p, $w } }
      my %far = @far; my $k = ($ENV{SYSTEMROOT} || 'C:/Windows') . '/System32/taskkill.exe';
      if (%far) {
        $kid = fork();
        if (defined $kid && !$kid) { $ENV{MSYS2_ARG_CONV_EXCL} = '*'; open(STDOUT, '>', '/dev/null'); open(STDERR, '>', '/dev/null'); exec { $k } $k, '/T', '/F', map { ('/PID', $_) } values %far or POSIX::_exit(1) }
        @p = grep { !$far{$_} } @p;
      }
    }
    kill 'KILL', @p if @p;
    done_with($kid) if $kid;
    select undef, undef, undef, 0.1;
    # What has ended stays in the list until it is asked after.
    1 while waitpid(-1, WNOHANG) > 0;
  }
}

# The command's mark: every program it starts has it. A keeper that somebody else ended leaves the command running; the app
# sends another then, only to clear up.
($mark) = $dir =~ m{([^/]+/[^/]+)$};
if (delete $ENV{ENSEMBLE_RUN_SWEEP}) {
  # A clock may have been set a little meanwhile.
  $sweep = 1; $since = int($1 / 1000) - 10 if (slurp("$dir/pid") || '') =~ /^1 \d+ (\d+)/;
  # Read before anything else: the folder may go with its chat while this one is still at it.
  for (split /\n/, slurp("$dir/seen") // '') { my ($w, $a, $b) = split ' '; $seen{$w} = [$a, $b] if $a }
  $child = group_left() unless $win; if (end_all()) { open(my $h, '>', "$dir/swept") } exit 0;
}
my $me = $win ? slurp("/proc/$$/winpid") : $$; chomp $me;
sysopen(my $claim, "$dir/pid", O_CREAT | O_EXCL | O_WRONLY) or exit 3;
syswrite $claim, "1 $me " . ms() . "\n"; close $claim; $since = int(time()) - 10;
my ($shell, $cwd, $hours, $alive, $first, $last) = split /\n/, slurp("$dir/spec");
my $chunk = 1024 * 1024; $chunk = $first if $first < $chunk;

pipe(my $r, my $w) or exit 4;
$child = fork(); defined $child or finish(126, 'ended');
if (!$child) {
  close $r; setsid(); $ENV{ENSEMBLE_RUN} = $mark;
  if (!$win && open(my $h, '>', "$dir/group")) { print $h "$$\n"; close $h }
  open(STDIN, '<', '/dev/null'); open(STDOUT, '>&', $w); open(STDERR, '>&', $w); close $w;
  $SIG{$_} = 'DEFAULT' for qw(HUP INT TERM PIPE);
  if (!chdir $cwd) { syswrite STDERR, "The folder $cwd cannot be opened: $!\n"; POSIX::_exit(126) }
  exec { $shell } $shell, '-l', "$dir/command" or do { syswrite STDERR, "$shell cannot be started: $!\n"; POSIX::_exit(127) };
}
close $w;

my ($out, $n, $size, $total, $dropped, $eof) = (undef, 0, 0, 0, 0, 0);
sysopen($out, "$dir/out.log", O_CREAT | O_WRONLY | O_APPEND);
my $keep = int(($last + $chunk - 1) / $chunk);
sub put {
  my ($data) = @_; $total += length $data;
  while (length $data) {
    my $most = $n ? $chunk : $first;
    if ($size >= $most) {
      close $out if $out; $n++; $size = 0;
      sysopen($out, "$dir/out.$n", O_CREAT | O_WRONLY | O_APPEND) or $out = undef;
      my $old = $n - $keep - 1;
      if ($old >= 1) { my $s = -s "$dir/out.$old"; $dropped += $s || 0; unlink "$dir/out.$old" }
    }
    my $part = substr($data, 0, $most - $size, '');
    # A full drive: what does not fit is left out, the command goes on.
    my $wrote = $out ? syswrite($out, $part) : 0; $dropped += length($part) - ($wrote || 0); $size += length $part;
  }
}

sub finish {
  my ($code, $how) = @_;
  if ($n) {
    # One file again: the beginning, what was left out in words, the end.
    if (sysopen(my $all, "$dir/out.log", O_WRONLY | O_APPEND)) {
      syswrite $all, "\n[ … $dropped bytes left out here … ]\n" if $dropped;
      for my $i (($n - $keep > 1 ? $n - $keep : 1) .. $n) { my $t = slurp("$dir/out.$i"); if (defined $t) { my $x = syswrite $all, $t; unlink "$dir/out.$i" if defined $x && $x == length $t } }
      close $all;
    }
  }
  my $text = "$code " . ms() . " $how\n";
  for (1 .. 1200) {
    if (open(my $h, '>', "$dir/exit.tmp")) { my $ok = syswrite $h, $text; close $h; exit 0 if $ok && $ok == length $text && rename "$dir/exit.tmp", "$dir/exit" }
    exit 6 unless -e "$dir/spec";
    utime undef, undef, "$dir/pid"; select undef, undef, undef, 0.5;
  }
  exit 5;
}

my ($code, $quiet, $beat, $away, $lost) = (undef, 0, 0, 0, 0);
while (1) {
  # Whether it had ended before this look at its output: only then is an empty look the last one.
  my $ended = defined $code;
  my $in = ''; vec($in, fileno($r), 1) = 1 unless $eof;
  my $got = $eof ? do { select undef, undef, undef, 0.1; 0 } : select($in, undef, undef, 0.2);
  if ($got) {
    my $read = sysread $r, my $data, 65536;
    if ($read) { put($data) } else { $eof = 1 }
    $got = 0 unless $read;
  }
  if (!defined $code && waitpid($child, WNOHANG) == $child) { $code = WIFSIGNALED($?) ? 128 + WTERMSIG($?) : WEXITSTATUS($?); $quiet = time() }
  # It ended. Something it left behind may still hold its output open: that is not waited for.
  if (defined $code && ($eof || ($ended && !$got) || time() - $quiet > 3)) { finish($code, 'ended') }
  # Often at first, when a program that only starts another is over quickly.
  note_far() if $win && !defined $code && time() - ($looked || 0) > ($beat && time() - $^T > 10 ? 2 : 0.4);
  note_near() if $bare && !defined $code && time() - ($nearer || 0) > ($beat && time() - $^T > 10 ? 2 : 0.4);
  if (time() - $beat >= 2) {
    # Counted, not read off a clock: a computer that slept was not without the app.
    my $t = $beat; $beat = time(); utime undef, undef, "$dir/pid";
    my $seen = (stat $alive)[9] || 0;
    $away = $beat - $seen > 90 ? $away + ($t ? 2 : 0) : 0;
    if ($hours && $away > $hours * 3600) { end_all(); finish(130, 'left') }
  }
  # Its folder was deleted with the chat: whoever did that wants it ended as well.
  $lost = -e "$dir/spec" ? 0 : $lost + 1;
  if ($lost > 2) { end_all(); exit 6 }
  if (-e "$dir/stop") { end_all(); finish(130, 'stopped') }
}
`
