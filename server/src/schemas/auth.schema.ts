import { z } from 'zod';

export const RegisterSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Kullanıcı adı en az 3 karakter olmalıdır.')
    .max(32, 'Kullanıcı adı en fazla 32 karakter olabilir.')
    .regex(
      /^[a-zA-Z0-9_çğıöşüÇĞİÖŞÜ-]+$/,
      'Kullanıcı adı yalnızca harf, rakam, tire ve alt çizgi içerebilir.'
    ),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Geçerli bir e-posta adresi girin.')
    .max(120),
  password: z
    .string()
    .min(8, 'Şifre en az 8 karakter olmalıdır.')
    .max(128, 'Şifre en fazla 128 karakter olabilir.'),
});

export const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Geçerli bir e-posta adresi girin.'),
  password: z.string().min(1, 'Şifre gereklidir.').max(128),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
