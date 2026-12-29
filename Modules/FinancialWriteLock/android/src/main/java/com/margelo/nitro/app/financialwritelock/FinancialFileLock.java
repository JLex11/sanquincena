package com.margelo.nitro.app.financialwritelock;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.channels.FileLock;

/** Keep the inode stable. Closing another descriptor for it can drop a process's POSIX locks. */
public final class FinancialFileLock {
  private static FinancialFileLock owner;
  private RandomAccessFile file;
  private FileLock lock;

  public boolean tryAcquire(File path) throws IOException {
    synchronized (FinancialFileLock.class) {
      if (owner != null) return false;
      file = new RandomAccessFile(path, "rw");
      try {
        lock = file.getChannel().tryLock();
        if (lock == null) return false;
        owner = this;
        return true;
      } finally {
        if (owner != this) file.close();
      }
    }
  }

  public void release() throws IOException {
    synchronized (FinancialFileLock.class) {
      if (owner != this) throw new IllegalStateException("Financial lock not held");
      try {
        lock.release();
      } finally {
        owner = null;
        file.close();
      }
    }
  }
}
