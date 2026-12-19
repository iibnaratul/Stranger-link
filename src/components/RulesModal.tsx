import React from 'react';
import { BookOpen, Shield, X } from 'lucide-react';

interface RulesModalProps {
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ onClose }) => (
  <div
    role="dialog"
    aria-modal="true"
    aria-label="সম্প্রদায়ের নিয়মাবলি"
    data-testid="rules-modal"
    className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-sm"
  >
    <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-[var(--text-primary)]/12 bg-[var(--surface)] p-6 space-y-4 max-h-[90vh] overflow-y-auto">
      <div className="flex items-center justify-between border-b border-[var(--text-primary)]/10 pb-3">
        <h2 className="font-display text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-[var(--accent-connection)]" aria-hidden="true" />
          <span>STRANGER//LINK নিয়মাবলি (বাংলা)</span>
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="নিয়মাবলি বন্ধ করো"
          className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <ul className="space-y-2.5 text-xs text-[var(--text-primary)]/90 leading-relaxed list-disc pl-5">
        <li>
          <strong>শুধুমাত্র ১৮+:</strong> আড্ডা ও ছায়া ফিড উভয়ই ১৮ বছর বা তার বেশি বয়সীদের জন্য।
        </li>
        <li>
          <strong>ব্যক্তিগত তথ্য শেয়ার করো না:</strong> ফোন নম্বর, বিকাশ/নগদ/রকেট নম্বর, ঠিকানা,
          ফেসবুক/ইনস্টাগ্রাম লিংক বা ইমেইল দেওয়া যাবে না। বাংলা সংখ্যায় লিখলেও স্বয়ংক্রিয়ভাবে ব্লক করা হয়।
        </li>
        <li>
          <strong>সম্মানজনক আচরণ:</strong> হুমকি, হয়রানি, অশ্লীল কনটেন্ট, প্রতারণা বা স্প্যাম নিষিদ্ধ।
          কোনো পোস্টে ৩ জন আলাদা মানুষ রিপোর্ট করলে পোস্টটি সাথে সাথে লুকানো হয়।
        </li>
        <li>
          <strong>গোপন “শুনলাম”:</strong> ছায়া ফিডে কোনো লাইক প্রতিযোগিতা বা অ্যালগরিদম নেই।
          কতজন “শুনলাম” দিয়েছে তা শুধু লেখকই দেখতে পায়।
        </li>
        <li>
          <strong>সৎ স্টোরেজ সীমা:</strong> বর্তমানে কোনো স্থায়ী ডেটাবেস ব্যবহার করা হয়নি। পোস্টগুলো ২৪ ঘণ্টা
          থাকে অথবা সার্ভার রিস্টার্ট/স্লিপ হলেই স্বয়ংক্রিয়ভাবে মুছে যায়।
        </li>
        <li>
          <strong>পোস্ট সীমা:</strong> স্প্যাম ঠেকাতে প্রতি ঘণ্টায় সর্বোচ্চ ৫টি এবং দিনে ৩০টি পোস্ট করা যাবে।
        </li>
      </ul>

      <div className="rounded-xl border border-[var(--accent-connection)]/25 bg-[var(--accent-connection)]/8 p-3 text-xs text-[var(--text-muted)] flex items-start gap-2">
        <Shield className="h-4 w-4 text-[var(--accent-connection)] shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          যেকোনো সময় খারাপ লাগলে <strong className="text-[var(--text-primary)]">রিপোর্ট</strong>,{' '}
          <strong className="text-[var(--text-primary)]">ব্লক</strong> অথবা{' '}
          <strong className="text-[var(--danger)]">Panic Exit</strong> ব্যবহার করো।
        </span>
      </div>

      <button
        type="button"
        onClick={onClose}
        className="w-full rounded-xl bg-[var(--accent-connection)] px-4 py-3 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] min-h-[46px] cursor-pointer"
      >
        বুঝেছি
      </button>
    </div>
  </div>
);
