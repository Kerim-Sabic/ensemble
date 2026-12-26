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
//             it lives. Made by the app: "0", and the command never starts. So a start that was cut short is certain.
//   out.log   what it said. Past the first part: out.1, out.2 …, of which the last are kept and added at the end
//   stop      the app wants it ended, with everything it started
//   exit      written last, by a rename: "<code> <ended, ms> <ended|stopped|left>"
export const KEEPER = String.raw`use strict; use warnings; use POSIX qw(:sys_wait_h setsid); use Fcntl; use Time::HiRes qw(time);
my $dir = $ENV{ENSEMBLE_RUN_DIR} or exit 2; delete $ENV{ENSEMBLE_RUN_DIR};
my $win = $^O =~ /^(msys|cygwin)$/;
chdir '/'; $SIG{HUP} = $SIG{INT} = $SIG{TERM} = 'IGNORE'; $SIG{PIPE} = 'IGNORE';
sub slurp { my ($f) = @_; open(my $h, '<', $f) or return undef; binmode $h; local $/; my $t = <$h>; close $h; $t }
sub ms { int(time() * 1000) }
my $me = $win ? slurp("/proc/$$/winpid") : $$; chomp $me;
sysopen(my $claim, "$dir/pid", O_CREAT | O_EXCL | O_WRONLY) or exit 3;
syswrite $claim, "1 $me " . ms() . "\n"; close $claim;
my ($shell, $cwd, $hours, $alive, $first, $last) = split /\n/, slurp("$dir/spec");
my $chunk = 1024 * 1024; $chunk = $first if $first < $chunk;

pipe(my $r, my $w) or exit 4;
my $child = fork(); defined $child or finish(126, 'ended');
if (!$child) {
  close $r; setsid();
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

# Everything of the command: what is in its session, and what those started (on Windows by the system's own list).
sub tree {
  my @p;
  if ($win) {
    opendir(my $d, '/proc') or return; my @all = grep { /^\d+$/ } readdir $d; closedir $d;
    for my $p (@all) {
      my $s = slurp("/proc/$p/sid"); next unless defined $s; chomp $s; next unless $s eq $child;
      my $x = slurp("/proc/$p/winpid"); if (defined $x) { chomp $x; push @p, $x }
    }
    return @p;
  }
  my (%kids, %in);
  for (split /\n/, ${"`"}ps -A -o pid=,ppid=,pgid=${"`"}) { my ($p, $pp, $g) = split ' '; push @{$kids{$pp}}, $p; $in{$p} = 1 if $g == $child }
  my @todo = ($child, keys %in); while (defined(my $p = shift @todo)) { for (@{$kids{$p} || []}) { push @todo, $_ unless $in{$_}++ } }
  return keys %in;
}
sub end_all {
  for (1 .. 5) {
    my @p = tree() or last;
    if ($win) {
      my $k = ($ENV{SYSTEMROOT} || 'C:/Windows') . '/System32/taskkill.exe';
      my $pid = fork();
      if (defined $pid && !$pid) { $ENV{MSYS2_ARG_CONV_EXCL} = '*'; open(STDOUT, '>', '/dev/null'); open(STDERR, '>', '/dev/null'); exec { $k } $k, '/T', '/F', map { ('/PID', $_) } @p or POSIX::_exit(1) }
      waitpid $pid, 0 if $pid;
    }
    else { kill 'KILL', @p }
    kill 'KILL', -$child; select undef, undef, undef, 0.15;
  }
  waitpid $child, WNOHANG;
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
    utime undef, undef, "$dir/pid"; select undef, undef, undef, 0.5;
  }
  exit 5;
}

my ($code, $quiet, $beat, $away) = (undef, 0, 0, 0);
while (1) {
  my $in = ''; vec($in, fileno($r), 1) = 1 unless $eof;
  my $got = $eof ? do { select undef, undef, undef, 0.1; 0 } : select($in, undef, undef, 0.2);
  if ($got) {
    my $read = sysread $r, my $data, 65536;
    if ($read) { put($data) } else { $eof = 1 }
    $got = 0 unless $read;
  }
  if (!defined $code && waitpid($child, WNOHANG) == $child) { $code = WIFSIGNALED($?) ? 128 + WTERMSIG($?) : WEXITSTATUS($?); $quiet = time() }
  # It ended. Something it left behind may still hold its output open: that is not waited for.
  if (defined $code && ($eof || !$got || time() - $quiet > 3)) { finish($code, 'ended') }
  if (time() - $beat >= 2) {
    # Counted, not read off a clock: a computer that slept was not without the app.
    my $t = $beat; $beat = time(); utime undef, undef, "$dir/pid";
    my $seen = (stat $alive)[9] || 0;
    $away = $beat - $seen > 90 ? $away + ($t ? 2 : 0) : 0;
    if ($hours && $away > $hours * 3600) { end_all(); finish(130, 'left') }
  }
  if (-e "$dir/stop") { end_all(); finish(130, 'stopped') }
}
`
